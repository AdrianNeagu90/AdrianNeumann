/*
 * Tiny native launcher for GestureControl.app.
 *
 * macOS attaches Camera and Accessibility permissions to the app that started a
 * process. A real (compiled) main executable makes macOS show the permission
 * prompts for "GestureControl" and remember them, which a shell-script main
 * executable does not do reliably. This program just runs
 * Contents/Resources/launch.sh as a child process and waits for it.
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

extern char **environ;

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

int main(void) {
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
