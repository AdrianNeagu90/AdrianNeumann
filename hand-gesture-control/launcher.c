/*
 * Native launcher for GestureControl.app.
 *
 * macOS ties Camera and Accessibility (mouse control) permissions to the app
 * that does the work. To make that unambiguously "GestureControl", Python runs
 * *inside* this program (embedded) instead of as a separate Python app.
 *
 *   GestureControl          -> runs Contents/Resources/launch.sh (sets up the log,
 *                              shows an error dialog if something goes wrong)
 *   GestureControl --run    -> launch.sh calls this: starts the embedded Python and
 *                              runs gesture_control.py from the app's data folder
 *
 * Without -DEMBED_PYTHON it is only the first part and launch.sh starts the
 * venv's Python itself.
 */
#include <limits.h>
#include <libgen.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>
#ifdef __APPLE__
#include <mach-o/dyld.h>
#endif
#ifdef EMBED_PYTHON
#include <Python.h>
#endif

extern char **environ;

#ifdef EMBED_PYTHON
/* Adds the app's virtualenv to sys.path and runs the app script as __main__. */
static const char *BOOTSTRAP =
    "import glob, os, runpy, site, sys\n"
    "d = os.environ.get('GESTURE_CONTROL_DATA_DIR') or os.path.expanduser("
    "'~/Library/Application Support/GestureControl')\n"
    "v = '%d.%d' % sys.version_info[:2]\n"
    "for sp in glob.glob(os.path.join(d, 'venv', 'lib', 'python' + v, 'site-packages')):\n"
    "    site.addsitedir(sp)\n"
    "script = os.environ.get('GESTURE_CONTROL_SCRIPT') or os.path.join(d, 'app', 'gesture_control.py')\n"
    "sys.argv = [script]\n"
    "runpy.run_path(script, run_name='__main__')\n";
#endif

static int executable_path(char *buf, size_t size) {
#ifdef __APPLE__
    uint32_t sz = (uint32_t)size;
    return _NSGetExecutablePath(buf, &sz);
#else
    ssize_t n = readlink("/proc/self/exe", buf, size - 1);
    if (n < 0) return -1;
    buf[n] = '\0';
    return 0;
#endif
}

int main(int argc, char **argv) {
#ifdef EMBED_PYTHON
    if (argc > 1 && strcmp(argv[1], "--run") == 0) {
        char *py_argv[] = {argv[0], "-c", (char *)BOOTSTRAP, NULL};
        return Py_BytesMain(3, py_argv);
    }
#else
    (void)argc;
    (void)argv;
#endif

    char exe[PATH_MAX], real[PATH_MAX], dir[PATH_MAX], script[PATH_MAX + 64];
    if (executable_path(exe, sizeof exe) != 0 || !realpath(exe, real)) {
        fprintf(stderr, "launcher: cannot find own path\n");
        return 1;
    }
    strncpy(dir, dirname(real), sizeof dir - 1);
    dir[sizeof dir - 1] = '\0';
    snprintf(script, sizeof script, "%s/../Resources/launch.sh", dir);

    char *args[] = {"/bin/bash", script, NULL};
    pid_t pid;
    if (posix_spawn(&pid, "/bin/bash", NULL, NULL, args, environ) != 0) {
        perror("launcher: posix_spawn");
        return 1;
    }
    int status = 0;
    if (waitpid(pid, &status, 0) < 0) return 1;
    return WIFEXITED(status) ? WEXITSTATUS(status) : 1;
}
