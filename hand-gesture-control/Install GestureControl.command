#!/bin/bash
# Double-click this file in Finder to build GestureControl.app and put it in
# your Applications folder. Re-run it any time to update the app.
set -euo pipefail

APP_NAME="GestureControl"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
DATA_DIR="$HOME/Library/Application Support/$APP_NAME"
VENV="$DATA_DIR/venv"
BUILD_DIR="$(mktemp -d)"
APP="$BUILD_DIR/$APP_NAME.app"

if [ -w /Applications ]; then DEST_DIR="/Applications"; else DEST_DIR="$HOME/Applications"; fi

echo "=== Installing $APP_NAME (version 1.5) ==="

# ---- 1. Find Python 3 --------------------------------------------------------
find_python() {
  for p in /opt/homebrew/bin/python3 /usr/local/bin/python3 \
           /Library/Frameworks/Python.framework/Versions/Current/bin/python3 \
           "$(command -v python3 || true)" /usr/bin/python3; do
    if [ -n "$p" ] && [ -x "$p" ] && "$p" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' 2>/dev/null; then
      echo "$p"; return 0
    fi
  done
  return 1
}
if ! PYTHON="$(find_python)"; then
  echo
  echo "Python 3.9+ was not found. Install it from https://www.python.org/downloads/macos/"
  echo "(or run 'brew install python'), then double-click this installer again."
  read -n 1 -s -r -p "Press any key to close..."; exit 1
fi
echo "Using Python: $PYTHON ($("$PYTHON" --version))"

# ---- 2. Create the virtual environment and install dependencies --------------
mkdir -p "$DATA_DIR"
if [ ! -x "$VENV/bin/python" ]; then
  echo "Creating Python environment in: $DATA_DIR"
  "$PYTHON" -m venv "$VENV"
fi
echo "Installing dependencies (first time takes a minute or two)..."
"$VENV/bin/python" -m pip install --upgrade pip >/dev/null
"$VENV/bin/python" -m pip install -r "$SRC_DIR/requirements.txt"

# ---- 3. Build the .app bundle ------------------------------------------------
echo "Building $APP_NAME.app ..."
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
# The Python code lives outside the app bundle, so updating it does not change the
# app's signature (macOS ties Camera/Accessibility permissions to that signature).
mkdir -p "$DATA_DIR/app"
cp "$SRC_DIR/gesture_control.py" "$SRC_DIR/requirements.txt" "$DATA_DIR/app/"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$APP_NAME</string>
  <key>CFBundleDisplayName</key><string>Gesture Control</string>
  <key>CFBundleIdentifier</key><string>local.gesturecontrol</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>$APP_NAME</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSCameraUsageDescription</key><string>Gesture Control uses the camera to track your hand.</string>
</dict>
</plist>
PLIST

cat > "$APP/Contents/Resources/launch.sh" <<'LAUNCHER'
#!/bin/bash
# Launcher for GestureControl.app
DATA_DIR="$HOME/Library/Application Support/GestureControl"
VENV="$DATA_DIR/venv"
LOG="$DATA_DIR/gesture_control.log"
SCRIPT="$DATA_DIR/app/gesture_control.py"
mkdir -p "$DATA_DIR"

if [ ! -x "$VENV/bin/python" ]; then
  osascript -e 'display alert "Gesture Control is not set up" message "Double-click \"Install GestureControl.command\" again to finish setup." as critical'
  exit 1
fi

export GESTURE_CONTROL_DATA_DIR="$DATA_DIR"
export PYTHONUNBUFFERED=1
cd "$DATA_DIR"
EXE="$(cd "$(dirname "$0")/.." && pwd)/MacOS/GestureControl"
if [ -f "$(dirname "$0")/embedded-python" ]; then
  # Python runs inside GestureControl itself, so macOS sees one app for permissions.
  "$EXE" --run >"$LOG" 2>&1
else
  "$VENV/bin/python" "$SCRIPT" >"$LOG" 2>&1
fi
STATUS=$?
if [ $STATUS -ne 0 ]; then
  MSG="$(grep -E '\[error\]|Error|error' "$LOG" | tail -n 4 | sed 's/"/\\"/g')"
  [ -z "$MSG" ] && MSG="$(tail -n 4 "$LOG" | sed 's/"/\\"/g')"
  osascript -e "display alert \"Gesture Control stopped with an error\" message \"$MSG

Full log: $LOG\" as critical"
fi
exit $STATUS
LAUNCHER
chmod +x "$APP/Contents/Resources/launch.sh"

# Main executable: a compiled launcher with Python embedded, so macOS ties the
# Camera/Accessibility permissions to GestureControl itself. Falls back to a plain
# launcher, then to the shell script, if that can't be built.
EMBED_FLAGS=()
if FLAGS_OUT="$("$VENV/bin/python" "$SRC_DIR/pyembed_flags.py" 2>/dev/null)"; then
  while IFS= read -r line; do [ -n "$line" ] && EMBED_FLAGS+=("$line"); done <<< "$FLAGS_OUT"
fi
if xcode-select -p >/dev/null 2>&1 && [ ${#EMBED_FLAGS[@]} -gt 0 ] && \
   cc -O2 -o "$APP/Contents/MacOS/$APP_NAME" "$SRC_DIR/launcher.c" "${EMBED_FLAGS[@]}" 2>/dev/null; then
  touch "$APP/Contents/Resources/embedded-python"
  echo "Built native launcher with embedded Python."
elif xcode-select -p >/dev/null 2>&1 && cc -O2 -o "$APP/Contents/MacOS/$APP_NAME" "$SRC_DIR/launcher.c" 2>/dev/null; then
  echo "Built native launcher."
else
  echo "No C compiler found; using a script launcher (camera prompts may be less reliable)."
  cp "$APP/Contents/Resources/launch.sh" "$APP/Contents/MacOS/$APP_NAME"
fi
chmod +x "$APP/Contents/MacOS/$APP_NAME"

# App icon (optional)
if [ -f "$SRC_DIR/icon.png" ] && command -v iconutil >/dev/null; then
  ICONSET="$BUILD_DIR/AppIcon.iconset"; mkdir -p "$ICONSET"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$SRC_DIR/icon.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
    sips -z $((s*2)) $((s*2)) "$SRC_DIR/icon.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns" || true
fi

# Ad-hoc sign so macOS keeps the Camera/Accessibility permissions stable
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true

# ---- 4. Install into Applications ----------------------------------------------
cdhash() { codesign -dvvv "$1" 2>&1 | sed -n 's/^CDHash=//p'; }
mkdir -p "$DEST_DIR"
OLD_HASH=""
[ -d "$DEST_DIR/$APP_NAME.app" ] && OLD_HASH="$(cdhash "$DEST_DIR/$APP_NAME.app")"
NEW_HASH="$(cdhash "$APP")"
rm -rf "$DEST_DIR/$APP_NAME.app"
cp -R "$APP" "$DEST_DIR/"
rm -rf "$BUILD_DIR"
xattr -dr com.apple.quarantine "$DEST_DIR/$APP_NAME.app" 2>/dev/null || true

# One-time cleanup of permissions left stuck by earlier versions of this installer.
FORCE_RESET=0
if [ ! -f "$DATA_DIR/.permissions-reset-v1.5" ]; then FORCE_RESET=1; touch "$DATA_DIR/.permissions-reset-v1.5"; fi

if [ "$FORCE_RESET" = 0 ] && [ -n "$OLD_HASH" ] && [ "$OLD_HASH" = "$NEW_HASH" ]; then
  PERMS_RESET=0   # same app signature: existing permissions keep working
else
  # A changed app signature no longer matches saved permissions and macOS would
  # silently deny them. Clear them so macOS asks again.
  tccutil reset Camera local.gesturecontrol >/dev/null 2>&1 || true
  tccutil reset Accessibility local.gesturecontrol >/dev/null 2>&1 || true
  PERMS_RESET=1
fi

echo
echo "Done! $APP_NAME.app is in $DEST_DIR"
echo
if [ "$PERMS_RESET" = 1 ]; then
  echo "Permissions need to be granted (once):"
  echo "  1. Open $APP_NAME and click Allow for the camera."
  echo "  2. When asked, open System Settings > Privacy & Security > Accessibility"
  echo "     and turn on $APP_NAME (needed to move the mouse)."
  echo "  3. Quit the app with Q and open it again."
else
  echo "Updated. Your existing Camera and Accessibility permissions still apply."
fi
echo
open -R "$DEST_DIR/$APP_NAME.app"
read -n 1 -s -r -p "Press any key to close this window..."
echo
