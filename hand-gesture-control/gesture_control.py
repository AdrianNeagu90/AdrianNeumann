#!/usr/bin/env python3
"""
Hand Gesture Mouse Control for macOS
====================================

Control your Mac's mouse with hand gestures seen by the built-in webcam.

    Gesture                                  Action
    ---------------------------------------  ------------------------------
    Point with index finger, move it         Move the cursor
    Quick pinch (thumb + index)              Left click
    Two quick pinches                        Double click (open files/folders)
    Pinch and hold, move, release            Click and drag, release to drop
    Pinch thumb + middle finger              Right click
    Touch thumb to pinky                     Double click (open files/folders)
    Index + middle up, move hand up/down     Scroll
    Closed fist (hold briefly)               Pause / resume tracking

Press Q (or Esc) in the preview window to quit.

Requires: opencv-python, mediapipe, numpy, pyobjc-framework-Quartz
(falls back to pyautogui if Quartz is unavailable).
"""

# =============================================================================
# CONFIG - tweak these to taste
# =============================================================================

# --- Camera ------------------------------------------------------------------
CAMERA_INDEX = 0            # 0 = built-in FaceTime camera on most Macs
CAMERA_WIDTH = 640          # lower resolution = faster tracking
CAMERA_HEIGHT = 480
MIRROR_CAMERA = True        # mirror the image so moving right moves the cursor right

# --- Cursor mapping & sensitivity -------------------------------------------
# Only this centre box of the camera frame is mapped to the whole screen, so
# you don't have to stretch your arm to the frame edges. Values are fractions
# of the frame (0..1). The box is drawn in the preview window.
ACTIVE_AREA_CENTER = (0.50, 0.45)   # (x, y) centre of the box
ACTIVE_AREA_SIZE = (0.90, 0.80)     # (width, height) of the box at sensitivity 1.0
SENSITIVITY = 1.0                   # >1 = smaller box = less hand movement needed

# --- Smoothing (One Euro filter) ---------------------------------------------
# SMOOTHING_MIN_CUTOFF: lower = smoother/steadier when the hand is still
#                       (but slightly laggier). Try 0.5 .. 3.0
# SMOOTHING_BETA:       higher = less lag during fast movements. Try 0.001 .. 0.05
SMOOTHING_MIN_CUTOFF = 0.5
SMOOTHING_BETA = 0.008
CURSOR_DEADZONE_PX = 3.0            # ignore movements smaller than this (screen points)

# --- Pinch / click -----------------------------------------------------------
# Pinch distances are relative to hand size (wrist -> middle-finger knuckle),
# so they work at any distance from the camera.
PINCH_ON_DISTANCE = 0.28            # fingers closer than this = pinched
PINCH_OFF_DISTANCE = 0.40           # must open wider than this to release (hysteresis)
DRAG_HOLD_TIME = 0.6                # seconds a pinch must be held to start a drag
CLICK_COOLDOWN = 0.35               # minimum seconds between clicks (prevents doubles)
DOUBLE_CLICK_WINDOW = 1.0           # a 2nd quick pinch within this many seconds = double click
DOUBLE_CLICK_MAX_MOVE_PX = 80       # ...if the cursor stayed this close to the 1st click
CLICK_STICKY_TIME = 0.8             # after a click the cursor holds still this long...
CLICK_STICKY_PX = 60                # ...unless the hand moves it farther than this
FREEZE_CURSOR_WHILE_CLICKING = True # hold the cursor still during a quick pinch
CLICK_REWIND_TIME = 0.08            # snap back to where the cursor was this long before
                                    # the pinch (undoes drift while fingers close)

# --- Scroll ------------------------------------------------------------------
SCROLL_SENSITIVITY = 2500           # scroll pixels per full frame-height of hand movement
SCROLL_INVERT = False               # True to flip scroll direction
SCROLL_DEADZONE = 0.004             # ignore tiny hand movements while scrolling

# --- Pause (fist) ------------------------------------------------------------
FIST_HOLD_TIME = 0.6                # seconds to hold a fist to toggle pause
FIST_CURL_RATIO = 1.15              # fingertip must be within this x knuckle distance
                                    # from the wrist to count as curled

# --- Hand detection ----------------------------------------------------------
MIN_DETECTION_CONFIDENCE = 0.6
MIN_PRESENCE_CONFIDENCE = 0.5
MIN_TRACKING_CONFIDENCE = 0.5
MODEL_URL = ("https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
             "hand_landmarker/float16/1/hand_landmarker.task")
MODEL_FILENAME = "hand_landmarker.task"   # stored next to this script

# --- Preview window ----------------------------------------------------------
SHOW_PREVIEW = True
PREVIEW_SCALE = 0.75                # size of the preview window relative to the camera
WINDOW_NAME = "Gesture Control  (Q to quit)"

# =============================================================================
# END OF CONFIG
# =============================================================================

APP_VERSION = "1.8"

import math
import os
import sys
import time
import urllib.request
from collections import deque

import cv2
import numpy as np

# MediaPipe hand landmark indices
WRIST = 0
THUMB_TIP = 4
INDEX_MCP, INDEX_PIP, INDEX_TIP = 5, 6, 8
MIDDLE_MCP, MIDDLE_PIP, MIDDLE_TIP = 9, 10, 12
RING_MCP, RING_PIP, RING_TIP = 13, 14, 16
PINKY_MCP, PINKY_PIP, PINKY_TIP = 17, 18, 20

HAND_CONNECTIONS = [
    (0, 1), (1, 2), (2, 3), (3, 4),
    (0, 5), (5, 6), (6, 7), (7, 8),
    (5, 9), (9, 10), (10, 11), (11, 12),
    (9, 13), (13, 14), (14, 15), (15, 16),
    (13, 17), (17, 18), (18, 19), (19, 20),
    (0, 17),
]


# -----------------------------------------------------------------------------
# Mouse backends
# -----------------------------------------------------------------------------
class QuartzMouse:
    """Posts mouse events directly via Quartz: fastest and smoothest on macOS."""

    def __init__(self):
        import Quartz
        self.Q = Quartz
        bounds = Quartz.CGDisplayBounds(Quartz.CGMainDisplayID())
        self.width = int(bounds.size.width)
        self.height = int(bounds.size.height)
        self.x, self.y = self.width / 2, self.height / 2
        self.left_down = False

    def _post(self, event_type, button):
        Q = self.Q
        ev = Q.CGEventCreateMouseEvent(None, event_type, (self.x, self.y), button)
        Q.CGEventPost(Q.kCGHIDEventTap, ev)

    def move(self, x, y):
        Q = self.Q
        self.x, self.y = x, y
        if self.left_down:
            self._post(Q.kCGEventLeftMouseDragged, Q.kCGMouseButtonLeft)
        else:
            self._post(Q.kCGEventMouseMoved, Q.kCGMouseButtonLeft)

    def left_press(self):
        self.left_down = True
        self._post(self.Q.kCGEventLeftMouseDown, self.Q.kCGMouseButtonLeft)

    def left_release(self):
        self.left_down = False
        self._post(self.Q.kCGEventLeftMouseUp, self.Q.kCGMouseButtonLeft)

    def left_click(self):
        self.left_press()
        self.left_release()

    def left_double_click(self):
        # The 1st click was already sent; macOS recognises a double click when the
        # 2nd down/up pair carries click state 2.
        Q = self.Q
        for event_type in (Q.kCGEventLeftMouseDown, Q.kCGEventLeftMouseUp):
            ev = Q.CGEventCreateMouseEvent(None, event_type, (self.x, self.y), Q.kCGMouseButtonLeft)
            Q.CGEventSetIntegerValueField(ev, Q.kCGMouseEventClickState, 2)
            Q.CGEventPost(Q.kCGHIDEventTap, ev)

    def right_click(self):
        Q = self.Q
        self._post(Q.kCGEventRightMouseDown, Q.kCGMouseButtonRight)
        self._post(Q.kCGEventRightMouseUp, Q.kCGMouseButtonRight)

    def scroll(self, pixels):
        Q = self.Q
        ev = Q.CGEventCreateScrollWheelEvent(None, Q.kCGScrollEventUnitPixel, 1, int(pixels))
        Q.CGEventPost(Q.kCGHIDEventTap, ev)


class PyAutoGUIMouse:
    """Fallback backend (works, but a bit less smooth than Quartz)."""

    def __init__(self):
        import pyautogui
        pyautogui.PAUSE = 0
        pyautogui.FAILSAFE = False
        self.g = pyautogui
        self.width, self.height = pyautogui.size()
        self.x, self.y = self.width / 2, self.height / 2
        self.left_down = False

    def move(self, x, y):
        self.x, self.y = x, y
        self.g.moveTo(x, y, _pause=False)

    def left_press(self):
        self.left_down = True
        self.g.mouseDown(button="left", _pause=False)

    def left_release(self):
        self.left_down = False
        self.g.mouseUp(button="left", _pause=False)

    def left_click(self):
        self.g.click(button="left", _pause=False)

    def left_double_click(self):
        self.g.click(button="left", _pause=False)   # 1st click already sent

    def right_click(self):
        self.g.click(button="right", _pause=False)

    def scroll(self, pixels):
        # pyautogui scrolls in "clicks"; scale pixels down
        clicks = int(pixels / 10)
        if clicks:
            self.g.scroll(clicks, _pause=False)


def create_mouse():
    try:
        return QuartzMouse()
    except Exception as e:  # noqa: BLE001
        print(f"[info] Quartz unavailable ({e}); falling back to pyautogui.")
        return PyAutoGUIMouse()


# -----------------------------------------------------------------------------
# Smoothing
# -----------------------------------------------------------------------------
class OneEuroFilter:
    """Adaptive low-pass filter: steady when slow, responsive when fast.
    See https://gery.casiez.net/1euro/"""

    def __init__(self, min_cutoff, beta, d_cutoff=1.0):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.x_prev = None
        self.dx_prev = 0.0
        self.t_prev = None

    @staticmethod
    def _alpha(cutoff, dt):
        tau = 1.0 / (2 * math.pi * cutoff)
        return 1.0 / (1.0 + tau / dt)

    def reset(self, x=None, t=None):
        self.x_prev, self.t_prev, self.dx_prev = x, t, 0.0

    def __call__(self, x, t):
        if self.x_prev is None:
            self.reset(x, t)
            return x
        dt = max(t - self.t_prev, 1e-3)
        dx = (x - self.x_prev) / dt
        a_d = self._alpha(self.d_cutoff, dt)
        dx_hat = a_d * dx + (1 - a_d) * self.dx_prev
        cutoff = self.min_cutoff + self.beta * abs(dx_hat)
        a = self._alpha(cutoff, dt)
        x_hat = a * x + (1 - a) * self.x_prev
        self.x_prev, self.dx_prev, self.t_prev = x_hat, dx_hat, t
        return x_hat


# -----------------------------------------------------------------------------
# Hand geometry helpers
# -----------------------------------------------------------------------------
def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def hand_size(lm):
    return max(dist(lm[WRIST], lm[MIDDLE_MCP]), 1e-6)


def finger_extended(lm, tip, pip):
    """A finger is extended if its tip is farther from the wrist than its middle joint.
    Works regardless of hand rotation."""
    return dist(lm[tip], lm[WRIST]) > dist(lm[pip], lm[WRIST]) * 1.1


def finger_curled(lm, tip, mcp):
    """A finger is curled into the palm if its tip is close to the wrist."""
    return dist(lm[tip], lm[WRIST]) < dist(lm[mcp], lm[WRIST]) * FIST_CURL_RATIO


def active_area():
    cx, cy = ACTIVE_AREA_CENTER
    w = ACTIVE_AREA_SIZE[0] / max(SENSITIVITY, 0.1)
    h = ACTIVE_AREA_SIZE[1] / max(SENSITIVITY, 0.1)
    return cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2


def map_to_screen(px, py, screen_w, screen_h):
    x0, y0, x1, y1 = active_area()
    nx = np.clip((px - x0) / (x1 - x0), 0.0, 1.0)
    ny = np.clip((py - y0) / (y1 - y0), 0.0, 1.0)
    return nx * (screen_w - 1), ny * (screen_h - 1)


# -----------------------------------------------------------------------------
# Gesture controller
# -----------------------------------------------------------------------------
class GestureController:
    """Turns hand landmarks into mouse actions. `lm` is a list of 21 (x, y)
    tuples in normalised, already-mirrored image coordinates."""

    def __init__(self, mouse):
        self.mouse = mouse
        self.fx = OneEuroFilter(SMOOTHING_MIN_CUTOFF, SMOOTHING_BETA)
        self.fy = OneEuroFilter(SMOOTHING_MIN_CUTOFF, SMOOTHING_BETA)
        self.history = deque(maxlen=30)          # (t, x, y) of recent cursor positions

        self.paused = False
        self.fist_start = None
        self.fist_latched = False                # fist must open before it can toggle again

        self.pinching = False
        self.pinch_start = None
        self.dragging = False
        self.frozen_pos = None
        self.pinch_offset = (0.0, 0.0)           # keeps cursor from jumping during drag

        self.right_pinching = False
        self.pinky_pinching = False             # thumb + pinky = double click
        self.last_click = 0.0
        self.last_left_click = -1.0
        self.last_left_click_pos = (0.0, 0.0)
        self.sticky_pos = None                   # cursor held here briefly after a click
        self.sticky_until = 0.0

        self.scroll_anchor_y = None
        self.scroll_accum = 0.0

        self.gesture = "No hand"

    # -- helpers ---------------------------------------------------------------
    def _can_click(self, t):
        return t - self.last_click >= CLICK_COOLDOWN

    def _move_cursor(self, px, py, t):
        sx, sy = map_to_screen(px, py, self.mouse.width, self.mouse.height)
        sx, sy = self.fx(sx, t), self.fy(sy, t)
        if self.sticky_pos is not None:
            # Right after a click, hold the cursor still (so a double click lands on
            # the same spot) unless the hand clearly moves away.
            if (t < self.sticky_until and not self.dragging and
                    math.hypot(sx - self.sticky_pos[0], sy - self.sticky_pos[1]) < CLICK_STICKY_PX):
                self.history.append((t, self.mouse.x, self.mouse.y))
                return
            self.sticky_pos = None
        if math.hypot(sx - self.mouse.x, sy - self.mouse.y) >= CURSOR_DEADZONE_PX:
            self.mouse.move(sx, sy)
        self.history.append((t, self.mouse.x, self.mouse.y))

    def _position_before(self, t, seconds):
        target = t - seconds
        for ht, hx, hy in reversed(self.history):
            if ht <= target:
                return hx, hy
        return (self.history[0][1], self.history[0][2]) if self.history else (self.mouse.x, self.mouse.y)

    def _end_pinch(self):
        if self.dragging:
            self.mouse.left_release()
        self.pinching = self.dragging = False
        self.pinch_start = self.frozen_pos = None

    def _reset_filters(self):
        self.fx.reset()
        self.fy.reset()

    def release_all(self):
        """Call when the hand disappears or tracking pauses."""
        self._end_pinch()
        self.right_pinching = False
        self.pinky_pinching = False
        self.scroll_anchor_y = None
        self._reset_filters()

    # -- main update -------------------------------------------------------------
    def update(self, lm, t):
        if lm is None:
            self.release_all()
            self.fist_start = None
            self.fist_latched = False
            self.gesture = "Paused (no hand)" if self.paused else "No hand"
            return self.gesture

        size = hand_size(lm)
        index_up = finger_extended(lm, INDEX_TIP, INDEX_PIP)
        middle_up = finger_extended(lm, MIDDLE_TIP, MIDDLE_PIP)
        ring_up = finger_extended(lm, RING_TIP, RING_PIP)
        pinky_up = finger_extended(lm, PINKY_TIP, PINKY_PIP)
        d_index = dist(lm[THUMB_TIP], lm[INDEX_TIP]) / size
        d_middle = dist(lm[THUMB_TIP], lm[MIDDLE_TIP]) / size
        d_pinky = dist(lm[THUMB_TIP], lm[PINKY_TIP]) / size

        # ---- Fist: pause / resume ------------------------------------------------
        is_fist = all(finger_curled(lm, tip, mcp) for tip, mcp in
                      ((INDEX_TIP, INDEX_MCP), (MIDDLE_TIP, MIDDLE_MCP),
                       (RING_TIP, RING_MCP), (PINKY_TIP, PINKY_MCP)))
        if is_fist:
            if self.fist_start is None:
                self.fist_start = t
            if not self.fist_latched and t - self.fist_start >= FIST_HOLD_TIME:
                self.paused = not self.paused
                self.fist_latched = True
                self.release_all()
            self.gesture = "Fist" + (" (paused)" if self.paused else "")
            if not self.fist_latched:
                remaining = max(0.0, FIST_HOLD_TIME - (t - self.fist_start))
                self.gesture += f" - hold {remaining:.1f}s to {'resume' if self.paused else 'pause'}"
            return self.gesture
        self.fist_start = None
        self.fist_latched = False

        if self.paused:
            self.gesture = "PAUSED - make a fist to resume"
            return self.gesture

        # ---- Scroll: index + middle up, ring + pinky down, no pinch --------------
        is_scroll = (index_up and middle_up and not ring_up and not pinky_up
                     and d_index > PINCH_OFF_DISTANCE and d_middle > PINCH_OFF_DISTANCE
                     and not self.pinching)
        if is_scroll:
            if self.right_pinching:
                self.right_pinching = False
            y = (lm[INDEX_TIP][1] + lm[MIDDLE_TIP][1]) / 2
            if self.scroll_anchor_y is None:
                self.scroll_anchor_y = y
                self.scroll_accum = 0.0
            dy = y - self.scroll_anchor_y
            if abs(dy) > SCROLL_DEADZONE:
                # hand up (dy < 0) -> scroll up (positive wheel)
                amount = -dy * SCROLL_SENSITIVITY * (-1 if SCROLL_INVERT else 1)
                self.scroll_accum += amount
                whole = int(self.scroll_accum)
                if whole:
                    self.mouse.scroll(whole)
                    self.scroll_accum -= whole
                self.scroll_anchor_y = y
            self.gesture = "Scroll"
            return self.gesture
        if self.scroll_anchor_y is not None:
            self.scroll_anchor_y = None
            self._reset_filters()   # don't let the cursor jump after scrolling

        # ---- Double click: thumb + pinky ------------------------------------------
        if not self.pinching:
            # middle finger must be up, so a folded hand while pointing can't trigger it
            if middle_up and d_pinky < PINCH_ON_DISTANCE and d_pinky < d_index and d_pinky < d_middle:
                if not self.pinky_pinching:
                    self.pinky_pinching = True
                    if self._can_click(t):
                        self.mouse.left_click()
                        self.mouse.left_double_click()
                        self.last_click = t
                        self.last_left_click = -1.0
                        self.sticky_pos = (self.mouse.x, self.mouse.y)
                        self.sticky_until = t + CLICK_STICKY_TIME
                self.gesture = "Double click"
                return self.gesture
            if self.pinky_pinching and d_pinky > PINCH_OFF_DISTANCE:
                self.pinky_pinching = False
            if self.pinky_pinching:
                self.gesture = "Double click"
                return self.gesture

        # ---- Right click: thumb + middle pinch -----------------------------------
        if not self.pinching:
            if d_middle < PINCH_ON_DISTANCE and d_middle < d_index and d_middle < d_pinky:
                if not self.right_pinching:
                    self.right_pinching = True
                    if self._can_click(t):
                        self.mouse.right_click()
                        self.last_click = t
                self.gesture = "Right click"
                return self.gesture
            if self.right_pinching and d_middle > PINCH_OFF_DISTANCE:
                self.right_pinching = False
            if self.right_pinching:
                self.gesture = "Right click"
                return self.gesture

        # ---- Left pinch: click or drag -------------------------------------------
        index_tip = lm[INDEX_TIP]
        pinch_mid = ((lm[THUMB_TIP][0] + index_tip[0]) / 2, (lm[THUMB_TIP][1] + index_tip[1]) / 2)

        if not self.pinching and d_index < PINCH_ON_DISTANCE and d_index <= d_middle:
            self.pinching = True
            self.pinch_start = t
            # Track the pinch midpoint during a drag, offset so the cursor doesn't jump.
            self.pinch_offset = (index_tip[0] - pinch_mid[0], index_tip[1] - pinch_mid[1])
            if FREEZE_CURSOR_WHILE_CLICKING:
                self.frozen_pos = self._position_before(t, CLICK_REWIND_TIME)
                self.mouse.move(*self.frozen_pos)
        elif self.pinching and d_index > PINCH_OFF_DISTANCE:
            # Pinch released
            lx, ly = self.last_left_click_pos
            is_double = (not self.dragging
                         and t - self.last_left_click <= DOUBLE_CLICK_WINDOW
                         and math.hypot(self.mouse.x - lx, self.mouse.y - ly) <= DOUBLE_CLICK_MAX_MOVE_PX)
            if is_double:
                self.mouse.move(lx, ly)          # land exactly on the first click
                self.mouse.left_double_click()
                self.last_click = t
                self.last_left_click = -1.0      # a 3rd pinch starts a new click
                self.gesture = "Double click"
                self.sticky_pos, self.sticky_until = (lx, ly), t + CLICK_STICKY_TIME
            elif not self.dragging and self._can_click(t):
                self.mouse.left_click()
                self.last_click = t
                self.last_left_click = t
                self.last_left_click_pos = (self.mouse.x, self.mouse.y)
                self.sticky_pos, self.sticky_until = self.last_left_click_pos, t + CLICK_STICKY_TIME
                self.gesture = "Left click"
            else:
                self.gesture = "Drop" if self.dragging else "Pointer"
            self._end_pinch()
            self._reset_filters()
            return self.gesture

        if self.pinching:
            held = t - self.pinch_start
            if not self.dragging and held >= DRAG_HOLD_TIME:
                self.dragging = True
                self.mouse.left_press()
                self.frozen_pos = None
                # Start the filters from the current cursor so dragging begins smoothly.
                self.fx.reset(self.mouse.x, t)
                self.fy.reset(self.mouse.y, t)
            if self.dragging:
                px = pinch_mid[0] + self.pinch_offset[0]
                py = pinch_mid[1] + self.pinch_offset[1]
                self._move_cursor(px, py, t)
                self.gesture = "Dragging"
            else:
                self.gesture = "Pinch..."
            return self.gesture

        # ---- Move cursor with index finger ---------------------------------------
        if index_up:
            self._move_cursor(index_tip[0], index_tip[1], t)
            self.gesture = "Move"
        else:
            self._reset_filters()
            self.gesture = "Idle"
        return self.gesture


# -----------------------------------------------------------------------------
# MediaPipe setup
# -----------------------------------------------------------------------------
def ensure_model():
    # The .app launcher sets GESTURE_CONTROL_DATA_DIR so the model is stored
    # outside the app bundle; otherwise it lives next to this script.
    data_dir = os.environ.get("GESTURE_CONTROL_DATA_DIR") or os.path.dirname(os.path.abspath(__file__))
    os.makedirs(data_dir, exist_ok=True)
    path = os.path.join(data_dir, MODEL_FILENAME)
    if not os.path.exists(path):
        print(f"[info] Downloading hand tracking model (~8 MB) to {path} ...")
        try:
            tmp = path + ".part"
            urllib.request.urlretrieve(MODEL_URL, tmp)
            os.replace(tmp, path)
        except Exception as e:  # noqa: BLE001
            sys.exit(
                f"[error] Could not download the model: {e}\n"
                f"Download it manually from:\n  {MODEL_URL}\n"
                f"and save it as:\n  {path}\n"
                "(If you see an SSL certificate error with the python.org installer, run\n"
                " '/Applications/Python 3.x/Install Certificates.command'.)"
            )
    return path


def _stub_matplotlib():
    """MediaPipe imports matplotlib at load time, only for a 3-D plotting helper this
    app never calls. Importing the real matplotlib scans system fonts, which is slow
    and can crash on macOS (KeyError: '_items' in font_manager). Give MediaPipe a
    harmless placeholder instead."""
    if "matplotlib" in sys.modules:
        return
    import types
    mpl = types.ModuleType("matplotlib")
    mpl.__path__ = []          # mark as a package so 'matplotlib.pyplot' can be imported
    pyplot = types.ModuleType("matplotlib.pyplot")
    mpl.pyplot = pyplot
    sys.modules["matplotlib"] = mpl
    sys.modules["matplotlib.pyplot"] = pyplot


def create_landmarker(model_path):
    _stub_matplotlib()
    import mediapipe as mp
    from mediapipe.tasks import python as mp_tasks
    from mediapipe.tasks.python import vision

    options = vision.HandLandmarkerOptions(
        base_options=mp_tasks.BaseOptions(model_asset_path=model_path),
        running_mode=vision.RunningMode.VIDEO,
        num_hands=1,
        min_hand_detection_confidence=MIN_DETECTION_CONFIDENCE,
        min_hand_presence_confidence=MIN_PRESENCE_CONFIDENCE,
        min_tracking_confidence=MIN_TRACKING_CONFIDENCE,
    )
    return mp, vision.HandLandmarker.create_from_options(options)


# -----------------------------------------------------------------------------
# Preview drawing
# -----------------------------------------------------------------------------
ACCESSIBILITY_SETTINGS_URL = ("x-apple.systempreferences:"
                              "com.apple.preference.security?Privacy_Accessibility")


def has_mouse_permission(prompt=False):
    """True if macOS lets this app move/click the mouse (Accessibility permission).
    With prompt=True, macOS is asked to show its permission dialog and to add the
    app to the Accessibility list. Returns None if it can't be checked."""
    if sys.platform != "darwin":
        return True
    results = []
    try:
        from ApplicationServices import AXIsProcessTrustedWithOptions, kAXTrustedCheckOptionPrompt
        results.append(bool(AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt: prompt})))
    except Exception:  # noqa: BLE001
        pass
    try:
        import Quartz
        if prompt and not any(results) and hasattr(Quartz, "CGRequestPostEventAccess"):
            results.append(bool(Quartz.CGRequestPostEventAccess()))
        elif hasattr(Quartz, "CGPreflightPostEventAccess"):
            results.append(bool(Quartz.CGPreflightPostEventAccess()))
    except Exception:  # noqa: BLE001
        pass
    return any(results) if results else None


def log_permission_diagnostics():
    """Write how macOS sees this process to the log (helps debug permission issues)."""
    if sys.platform != "darwin":
        return
    lines = [f"python={sys.executable} ({sys.version.split()[0]})"]
    try:
        from AppKit import NSBundle
        b = NSBundle.mainBundle()
        lines.append(f"main bundle={b.bundleIdentifier()} at {b.bundlePath()}")
    except Exception as e:  # noqa: BLE001
        lines.append(f"main bundle=? ({e})")
    try:
        from ApplicationServices import AXIsProcessTrusted
        lines.append(f"AXIsProcessTrusted={bool(AXIsProcessTrusted())}")
    except Exception as e:  # noqa: BLE001
        lines.append(f"AXIsProcessTrusted=? ({e})")
    try:
        import Quartz
        lines.append(f"CGPreflightPostEventAccess={bool(Quartz.CGPreflightPostEventAccess())}")
    except Exception as e:  # noqa: BLE001
        lines.append(f"CGPreflightPostEventAccess=? ({e})")
    try:
        import subprocess
        chain, pid = [], os.getpid()
        while pid > 1 and len(chain) < 8:
            out = subprocess.run(["ps", "-o", "ppid=,comm=", "-p", str(pid)],
                                 capture_output=True, text=True).stdout.strip()
            if not out:
                break
            ppid, comm = out.split(None, 1)
            chain.append(f"{pid}:{comm}")
            pid = int(ppid)
        lines.append("process chain=" + " <- ".join(chain))
    except Exception as e:  # noqa: BLE001
        lines.append(f"process chain=? ({e})")
    for line in lines:
        print(f"[diag] {line}")


def draw_preview(frame, lm, controller, fps, mouse_allowed=True):
    h, w = frame.shape[:2]

    # Active area box
    x0, y0, x1, y1 = active_area()
    color_box = (80, 80, 80) if controller.paused else (255, 180, 0)
    cv2.rectangle(frame, (int(x0 * w), int(y0 * h)), (int(x1 * w), int(y1 * h)), color_box, 2)

    # Landmarks
    if lm is not None:
        pts = [(int(x * w), int(y * h)) for x, y in lm]
        line_color = (120, 120, 120) if controller.paused else (0, 220, 0)
        for a, b in HAND_CONNECTIONS:
            cv2.line(frame, pts[a], pts[b], line_color, 2)
        for i, p in enumerate(pts):
            r = 7 if i in (THUMB_TIP, INDEX_TIP, MIDDLE_TIP) else 4
            c = (0, 0, 255) if i in (THUMB_TIP, INDEX_TIP, MIDDLE_TIP) else (255, 255, 255)
            cv2.circle(frame, p, r, c, -1)

    # Status bar
    cv2.rectangle(frame, (0, 0), (w, 44), (0, 0, 0), -1)
    status_color = (0, 165, 255) if controller.paused else (0, 255, 255)
    cv2.putText(frame, controller.gesture, (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8,
                status_color, 2, cv2.LINE_AA)
    cv2.putText(frame, f"{fps:4.0f} fps", (w - 110, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.6,
                (200, 200, 200), 1, cv2.LINE_AA)
    if controller.paused:
        cv2.putText(frame, "PAUSED", (w // 2 - 80, h // 2), cv2.FONT_HERSHEY_SIMPLEX, 1.6,
                    (0, 165, 255), 4, cv2.LINE_AA)
    if not mouse_allowed:
        cv2.rectangle(frame, (0, h - 64), (w, h), (0, 0, 190), -1)
        cv2.putText(frame, "MOUSE BLOCKED: turn on GestureControl in", (10, h - 38),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2, cv2.LINE_AA)
        cv2.putText(frame, "Settings > Privacy & Security > Accessibility", (10, h - 12),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2, cv2.LINE_AA)
    return frame


# -----------------------------------------------------------------------------
# Main loop
# -----------------------------------------------------------------------------
CAMERA_SETTINGS_URL = "x-apple.systempreferences:com.apple.preference.security?Privacy_Camera"


def ensure_camera_permission():
    """Ask macOS for camera access and wait for the answer.
    Returns True (granted), False (denied) or None (couldn't check)."""
    if sys.platform != "darwin":
        return True
    try:
        import AVFoundation as AVF
    except ImportError:
        return None
    media = AVF.AVMediaTypeVideo
    status = AVF.AVCaptureDevice.authorizationStatusForMediaType_(media)
    # 0 = not asked yet, 1 = restricted, 2 = denied, 3 = allowed
    if status == 0:
        print("[info] Asking for camera permission - click Allow in the macOS dialog.")
        answer = {}

        def on_answer(granted):          # must return None: PyObjC requires a void block
            answer["granted"] = bool(granted)

        AVF.AVCaptureDevice.requestAccessForMediaType_completionHandler_(media, on_answer)
        deadline = time.monotonic() + 120
        while "granted" not in answer and time.monotonic() < deadline:
            time.sleep(0.1)
        status = AVF.AVCaptureDevice.authorizationStatusForMediaType_(media)
    return status == 3


def camera_error(message):
    if sys.platform == "darwin":
        os.system(f"open '{CAMERA_SETTINGS_URL}'")
    sys.exit(
        f"[error] {message}\n"
        "Turn on camera access for GestureControl (or your terminal app) in\n"
        "System Settings > Privacy & Security > Camera, then open it again."
    )


def open_camera():
    if ensure_camera_permission() is False:
        camera_error("Camera access was denied.")

    backend = cv2.CAP_AVFOUNDATION if sys.platform == "darwin" else cv2.CAP_ANY
    # Retry for a few seconds: right after permission is granted, or while another
    # app releases the camera, the first attempts can fail.
    deadline = time.monotonic() + 8
    while True:
        cap = cv2.VideoCapture(CAMERA_INDEX, backend)
        if cap.isOpened():
            ok, _ = cap.read()
            if ok:
                break
        cap.release()
        if time.monotonic() > deadline:
            camera_error(
                f"Could not open the camera (index {CAMERA_INDEX}). If permission is on, "
                "close other apps using the camera (FaceTime, Zoom, Photo Booth...) "
                "or try CAMERA_INDEX = 1.")
        time.sleep(0.5)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, CAMERA_WIDTH)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, CAMERA_HEIGHT)
    return cap


def main():
    model_path = ensure_model()
    mp, landmarker = create_landmarker(model_path)
    mouse = create_mouse()
    controller = GestureController(mouse)
    cap = open_camera()

    print(f"[info] Screen: {mouse.width}x{mouse.height}  |  backend: {type(mouse).__name__}")
    print(f"[info] GestureControl version {APP_VERSION}")
    log_permission_diagnostics()
    mouse_allowed = has_mouse_permission(prompt=True) is not False
    if not mouse_allowed:
        print("[warn] No Accessibility permission: the mouse can't be controlled yet.\n"
              "       Turn on GestureControl (or your terminal app) in System Settings >\n"
              "       Privacy & Security > Accessibility, then reopen the app.")
        os.system(f"open '{ACCESSIBILITY_SETTINGS_URL}'")
    perm_checked = time.monotonic()
    print("[info] Running. Make a fist to pause/resume. Press Q in the preview window to quit.")

    t0 = time.monotonic()
    last_ts_ms = -1
    fps, fps_t, fps_n = 0.0, time.monotonic(), 0

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                print("[warn] Camera frame not received; retrying...")
                time.sleep(0.05)
                continue
            if MIRROR_CAMERA:
                frame = cv2.flip(frame, 1)

            now = time.monotonic()
            ts_ms = int((now - t0) * 1000)
            if ts_ms <= last_ts_ms:          # MediaPipe needs strictly increasing timestamps
                ts_ms = last_ts_ms + 1
            last_ts_ms = ts_ms

            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            result = landmarker.detect_for_video(image, ts_ms)

            lm = None
            if result.hand_landmarks:
                lm = [(p.x, p.y) for p in result.hand_landmarks[0]]
            controller.update(lm, now)
            if not mouse_allowed and now - perm_checked > 2:
                perm_checked = now
                mouse_allowed = has_mouse_permission() is not False

            fps_n += 1
            if now - fps_t >= 0.5:
                fps = fps_n / (now - fps_t)
                fps_t, fps_n = now, 0

            if SHOW_PREVIEW:
                view = draw_preview(frame, lm, controller, fps, mouse_allowed)
                if PREVIEW_SCALE != 1.0:
                    view = cv2.resize(view, None, fx=PREVIEW_SCALE, fy=PREVIEW_SCALE)
                cv2.imshow(WINDOW_NAME, view)
                key = cv2.waitKey(1) & 0xFF
                if key in (ord("q"), ord("Q"), 27):
                    break
    except KeyboardInterrupt:
        pass
    finally:
        controller.release_all()   # never leave the mouse button stuck down
        cap.release()
        landmarker.close()
        cv2.destroyAllWindows()
        print("[info] Bye.")


if __name__ == "__main__":
    main()
