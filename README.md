# handtrack-neon-writing

A real-time webcam hand tracking app using **MediaPipe Hands** (CDN) that lets you “write” on the screen with your **index fingertip**.

## Run (VS Code Live Server)

1. Open this folder in VS Code.
2. Install the **Live Server** extension (if you don’t have it).
3. Right-click `index.html` and choose **Open with Live Server**.
4. Allow camera permissions in your browser.

> A local server is required for webcam access (opening the HTML file directly may fail).

## How to use

- **Draw:** raise **only your index finger**.
- **Stop drawing:** lower your index finger or raise other fingers.
- **Erase:** show an **open palm** (all 5 fingers extended) and move your hand.
- **Controls (top-left):**
  - **Line width**: changes stroke thickness
  - **Show skeleton**: toggles hand landmarks/connections overlay

## Gesture logic

MediaPipe returns 21 hand landmarks as **normalized coordinates** (`x`, `y` in the range 0..1 relative to the input frame).

### Index-only drawing

Drawing is enabled only when the index finger is extended and the other fingers are not:

- Index extended: landmark `8.y < 6.y`
- Middle extended: landmark `12.y < 10.y`
- Ring extended: landmark `16.y < 14.y`
- Pinky extended: landmark `20.y < 18.y`

If index is extended AND middle/ring/pinky are not, the app draws.

### Open-palm clear

When all five fingers are extended, the drawing canvas clears automatically. A cooldown prevents clearing more than once every ~900ms.

## Technical notes

- **Mirrored selfie view:** the video is mirrored with CSS (`transform: scaleX(-1)`).
- **Correct coordinate mapping:** because the video uses `object-fit: cover`, the app maps normalized landmark coordinates into the *covered* display rectangle (including cropping offsets), then mirrors X so drawing lines up with what you see.
- **Smoothing:** a simple **low-pass filter** is used on the fingertip position to reduce jitter.
- **Performance:** MediaPipe’s `Camera` utility drives processing efficiently (internally using `requestAnimationFrame`).

## Files

- `index.html` – layout + CDN scripts
- `style.css` – fullscreen video + overlay canvases + UI panel
- `app.js` – MediaPipe Hands setup, coordinate mapping, skeleton rendering, index-only draw + open-palm erase
