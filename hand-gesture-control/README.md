# Hand Gesture Control for macOS

Control your Mac's mouse with hand gestures through the built-in webcam.
Python 3, OpenCV, MediaPipe hand tracking, and Quartz mouse events.

## Gestures

| Gesture | Action |
|---|---|
| Point with your index finger and move it | Move the cursor |
| Quick pinch (thumb + index) | Left click |
| Two quick pinches in a row | Double click (open a folder or file) |
| Touch thumb to pinky (other fingers up) | Double click in one move (open a folder or file) |
| Pinch, hold about 0.35 s, move, release | Click and drag, then drop |
| Pinch thumb + middle finger | Right click |
| Index + middle finger up, move the hand up/down | Scroll |
| Closed fist, held about 0.6 s | Pause / resume tracking |
| **Q** or **Esc** in the preview window | Quit |

The preview window shows the hand landmarks, the current gesture, the FPS, and an
orange box. **Only the area inside the box is mapped to the full screen**, so small,
relaxed hand movements reach every corner.

## Install as a Mac app (double-click)

1. Put this folder anywhere on your Mac (for example, unzip `hand-gesture-control.zip` into Downloads).
2. Double-click **`Install GestureControl.command`**. A Terminal window opens and:
   - finds Python 3 (install it from [python.org](https://www.python.org/downloads/macos/) or `brew install python` if you don't have it),
   - installs the dependencies into `~/Library/Application Support/GestureControl`,
   - builds **GestureControl.app** and puts it in **Applications**.

   If macOS says the file "can't be opened" or comes from an unidentified developer, either go to
   System Settings → Privacy & Security, scroll down and click **Open Anyway**, or run it from Terminal:
   ```bash
   bash ~/Downloads/hand-gesture-control/"Install GestureControl.command"
   ```
3. Open **GestureControl** from Applications, Launchpad or Spotlight.
4. First launch:
   - Allow **Camera** access when asked.
   - Go to System Settings → Privacy & Security → **Accessibility** and turn on **GestureControl**
     (needed to move and click the mouse). If it's not in the list, click **+** and add it from Applications.
   - Quit the app with **Q** and open it again.

Quit the app with **Q** (or Esc) in its preview window. If it ever stops with an error, a dialog
shows what happened, and the full log is in `~/Library/Application Support/GestureControl/gesture_control.log`.
To update the app after changing `gesture_control.py`, double-click the installer again.
Updates keep your Camera and Accessibility permissions. If the mouse ever stops responding,
the preview shows a red **MOUSE BLOCKED** banner: turn **GestureControl** on in Accessibility
(or off and on again) and reopen the app.

To uninstall, delete `GestureControl.app` from Applications and the folder
`~/Library/Application Support/GestureControl`.

## Run from Terminal instead

### Setup

Requires macOS and Python 3.9 or later (Python 3.11–3.13 recommended).

```bash
cd hand-gesture-control
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

The first run downloads the MediaPipe hand model (~8 MB, `hand_landmarker.task`)
into this folder.

#### macOS permissions (one-time)

macOS asks for these the first time. Grant them to the app you run Python from
(Terminal, iTerm, VS Code, …):

1. **Camera**: System Settings → Privacy & Security → Camera
2. **Accessibility** (needed to move and click the mouse): System Settings → Privacy & Security → Accessibility

After changing a permission, **quit and reopen the terminal app** and run the
program again. If the cursor doesn't move but the preview works, Accessibility is
the missing permission.

#### Run

```bash
source .venv/bin/activate
python gesture_control.py
```

Tips:
- Sit about an arm's length from the camera, with your palm facing it.
- Good, even lighting helps tracking a lot.
- Keep your hand inside the orange box. Hitting the edge pins the cursor to the screen edge.
- Make a fist whenever you want to type or use the real mouse. That pauses tracking.

## Tuning

All settings are in the **CONFIG** section at the top of `gesture_control.py`:

| Setting | What it does |
|---|---|
| `SENSITIVITY` | Higher = smaller active box = less hand movement per screen width |
| `ACTIVE_AREA_CENTER` / `ACTIVE_AREA_SIZE` | Position and size of the box mapped to the screen |
| `SMOOTHING_MIN_CUTOFF` | Lower = steadier cursor when your hand is still (slightly more lag) |
| `SMOOTHING_BETA` | Higher = less lag during fast movements |
| `CURSOR_DEADZONE_PX` | Ignore tiny cursor movements |
| `PINCH_ON_DISTANCE` / `PINCH_OFF_DISTANCE` | How close fingers must be to pinch, and how far to release |
| `DRAG_HOLD_TIME` | How long to hold a pinch before it becomes a drag |
| `CLICK_COOLDOWN` | Minimum time between clicks (prevents double-firing) |
| `DOUBLE_CLICK_WINDOW` | Max time between two pinches to count as a double click |
| `CLICK_REWIND_TIME` | Undoes the small cursor drift while your fingers close for a click |
| `SCROLL_SENSITIVITY` / `SCROLL_INVERT` | Scroll speed and direction |
| `FIST_HOLD_TIME` | How long to hold a fist to pause/resume |
| `CAMERA_INDEX` | Use `1` and up for an external camera |
| `MIRROR_CAMERA` | Mirror the image so movement feels natural |

**Common adjustments**
- Cursor shaky → lower `SMOOTHING_MIN_CUTOFF` (e.g. `0.7`).
- Cursor feels laggy → raise `SMOOTHING_BETA` (e.g. `0.03`).
- Clicks fire when you don't mean them → lower `PINCH_ON_DISTANCE` (e.g. `0.22`).
- Clicks are hard to trigger → raise `PINCH_ON_DISTANCE` (e.g. `0.33`).
- Clicks turn into drags → raise `DRAG_HOLD_TIME`.

## How it works

- **Tracking**: MediaPipe `HandLandmarker` (Tasks API) finds 21 hand landmarks per frame.
  Recent MediaPipe releases removed the old `mp.solutions.hands` API, so this app uses the Tasks API.
- **Smoothing**: a [One Euro filter](https://gery.casiez.net/1euro/) smooths the cursor
  heavily when your hand is still and lightly when it moves fast, so it's steady and responsive.
- **Pinch detection** is normalized by hand size, so it works at any distance from the
  camera. It uses hysteresis (separate on/off thresholds), so it doesn't flicker.
- **Mouse control** posts Quartz `CGEvent`s directly (including real drag events) and falls
  back to `pyautogui` if Quartz is unavailable.
- If your hand leaves the frame, or you pause while dragging, the mouse button is released
  automatically, so it never gets stuck down.

## Troubleshooting

- **"Could not open the camera"**: the app opens the Camera settings for you. Turn on
  **GestureControl** there and reopen the app. If it's already on, close other apps using the
  camera (FaceTime, Zoom, Photo Booth) or set `CAMERA_INDEX = 1`. Still stuck? Run
  `tccutil reset Camera local.gesturecontrol` in Terminal and open the app again, so macOS asks fresh.
- **SSL error while downloading the model** (python.org Python): run
  `/Applications/Python 3.x/Install Certificates.command`, or download the model manually
  from the URL in the error message and save it as `hand_landmarker.task` next to the script.
- **Low FPS**: keep `CAMERA_WIDTH`/`CAMERA_HEIGHT` at 640×480 and close other heavy apps.
