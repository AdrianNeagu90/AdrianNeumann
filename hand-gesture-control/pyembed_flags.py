"""Print compiler flags to embed this Python into the GestureControl launcher.
Usage: <venv python> pyembed_flags.py  ->  prints one flag per line."""
import os
import sys
import sysconfig

base = sys.base_prefix
ver = "%d.%d" % sys.version_info[:2]

include = sysconfig.get_paths()["include"]
if not os.path.exists(os.path.join(include, "Python.h")):
    include = os.path.join(base, "include", "python" + ver)

framework = sysconfig.get_config_var("PYTHONFRAMEWORK")      # e.g. "Python" or "Python3"
lib = None
if framework and os.path.exists(os.path.join(base, framework)):
    lib = os.path.join(base, framework)                      # .../Versions/X.Y/Python3
else:
    for name in ("libpython%s.dylib" % ver, "libpython%s.so" % ver):
        cand = os.path.join(base, "lib", name)
        if os.path.exists(cand):
            lib = cand
            break
if not lib or not os.path.exists(os.path.join(include, "Python.h")):
    sys.exit("cannot find the Python library/headers to embed")

print("-I" + include)
print(lib)
# Frameworks are referenced via @rpath on some installs: add the folder that holds
# the .framework, plus the library's own folder.
fw_root = base.split(".framework")[0]
if ".framework" in base:
    print("-Wl,-rpath," + os.path.dirname(fw_root))
print("-Wl,-rpath," + os.path.dirname(lib))
print("-DEMBED_PYTHON")
