# Slideshow Maker — browser-only Photo to MP4 slideshow generator

A small Windows-friendly browser app that turns a selected folder of photos into an MP4 slideshow. Images are processed locally in the browser; there is no upload server.

## Requirements

- A recent desktop version of Google Chrome or Microsoft Edge.
- WebCodecs with H.264/AVC encoding enabled by the browser/device.
- Internet access when opening the app, because Mediabunny is imported from jsDelivr.
- A reasonably capable PC. 4K output and large photo collections require more memory and encoding time.

## Run on Windows

Do not rely on opening `index.html` directly from File Explorer. Run a local web server so the browser uses a secure local origin.

1. Open the directory of the project.
4. Run:

   ```bat
   py -m http.server 8000
   ```

   If `py` is unavailable, try:

   ```bat
   python -m http.server 8000
   ```

5. Open `http://localhost:8000` in Chrome or Edge.
6. Choose the folder containing your photos.
7. (Optional) Add a background music file (MP3, WAV, AAC, OGG, etc.)
8. Set duration, transition, resolution and frame rate.
9. Click **Create MP4 video** and wait for encoding to finish.
10. Click the generated download link.

Stop the local server with `Ctrl+C` in the command window.

## Features

- Reads a folder selected through the browser's directory picker (JPG, PNG, WebP, GIF, BMP, AVIF and TIFF; TIFF is decoded with UTIF, loaded from jsDelivr on demand).
- Natural filename sorting or modified-date sorting.
- Portrait and landscape photos are fitted inside the video frame.
- Optional blurred background generated from each photo.
- Optional brightness lift on the backdrop.
- Crossfade transitions.
- Configurable per-photo duration, transition length, resolution and frame rate.
- **Background music support** — add audio files and adjust volume; audio loops if video is longer.
- MP4 output using H.264/AVC.
- Export names include the photo folder and a timestamp (or `slideshow` if the folder name is unavailable); the Save As name can be edited.
- No server-side processing and no photo upload.

## Configuration defaults

The first lines of `slideshow.js` contain `DEFAULTS`:

- `slideSeconds`: seconds per photograph.
- `transitionSeconds`: crossfade duration.
- `width` and `height`: default video dimensions.
- `fps`: default frame rate.
- `bitrate`: output video bitrate.
- `blurRadius`: backdrop blur amount.
- `audioFadeSeconds`: length of the music fade-out at the end of the video.

The controls in the app override the relevant defaults.

## Important limitations

- The browser's WebCodecs implementation determines whether H.264 encoding is available. If encoding fails, try the latest Chrome or Edge and select 720p or 1080p.
- Chrome and Edge use the Save As dialog and stream the MP4 directly to disk. Other browsers fall back to an in-memory Blob download, which can use substantial RAM for long videos or 4K output.
- The browser needs access to the Mediabunny CDN on first load. The photos themselves remain local.
- Audio files are processed locally in the browser and are not uploaded.
- The "Stop" button cancels generation and discards the incomplete output.

## Dependencies

Mediabunny (loaded from jsDelivr as an ES module). It handles MP4 muxing and browser video encoding through WebCodecs.
