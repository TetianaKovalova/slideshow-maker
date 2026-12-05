// Default values are centralized here; the interface can override them.
const DEFAULTS = {
  slideSeconds: 7,
  transitionSeconds: 1.2,
  width: 1920,
  height: 1080,
  fps: 30,
  bitrate: 8_000_000,
  blurRadius: 38,
  audioFadeSeconds: 3
};

import {
  Output,
  Mp4OutputFormat,
  BufferTarget,
  StreamTarget,
  CanvasSource,
  AudioBufferSource,
  Quality
} from "https://cdn.jsdelivr.net/npm/mediabunny/+esm";

const $ = (id) => document.getElementById(id);
const folderInput = $("folderInput");
const audioInput = $("audioInput");
const canvas = $("previewCanvas");
const ctx = canvas.getContext("2d", { alpha: false });
const photos = [];
let randomFiles = null;
let audioFile = null;
let isRendering = false;
let stopRequested = false;
let lastExportTime = 0;

const supportedExtensions = /\.(jpe?g|png|webp|gif|bmp|avif|tiff?)$/i;
const tiffExtension = /\.tiff?$/i;

// Browsers cannot decode TIFF natively, so it is converted with UTIF (loaded only when needed).
async function decodeTiff(file) {
  const { default: UTIF } = await import("https://cdn.jsdelivr.net/npm/utif@3.1.0/+esm");
  const buffer = await file.arrayBuffer();
  const [page] = UTIF.decode(buffer);
  if (!page) throw new Error("No image found in TIFF file.");
  UTIF.decodeImage(buffer, page);
  const rgba = new Uint8ClampedArray(UTIF.toRGBA8(page));
  return createImageBitmap(new ImageData(rgba, page.width, page.height));
}

function decodeImage(file) {
  return tiffExtension.test(file.name)
    ? decodeTiff(file)
    : createImageBitmap(file, { imageOrientation: "from-image" });
}

function naturalCompare(a, b) {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
}

function suggestedVideoName(files) {
  const path = files[0]?.webkitRelativePath || "";
  const folder = path.includes("/") ? path.split("/")[0].replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").replace(/[. ]+$/, "").trim() : "";
  lastExportTime = Math.max(Date.now(), lastExportTime + 1);
  const date = new Date(lastExportTime);
  const pad = (value, length = 2) => String(value).padStart(length, "0");
  const timestamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`;
  return `${folder || "slideshow"}-${timestamp}.mp4`;
}

function getSortedFiles() {
  if ($("sortOrder").value === "random") {
    if (!randomFiles) {
      randomFiles = [...photos];
      for (let i = randomFiles.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [randomFiles[i], randomFiles[j]] = [randomFiles[j], randomFiles[i]];
      }
    }
    return [...randomFiles];
  }
  const files = [...photos];
  if ($("sortOrder").value === "modified") {
    files.sort((a, b) => a.lastModified - b.lastModified || naturalCompare(a, b));
  } else {
    files.sort(naturalCompare);
  }
  return files;
}

function formatTime(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

function currentSettings() {
  const [width, height] = $("resolution").value.split("x").map(Number);
  const slideSeconds = Number($("duration").value);
  return {
    ...DEFAULTS,
    slideSeconds,
    transitionSeconds: Math.min(Number($("transition").value), Math.max(0, slideSeconds - 0.1)),
    width,
    height,
    fps: Number($("fps").value),
    blurBackdrop: $("blurBackdrop").checked,
    brightBackdrop: $("brightBackdrop").checked,
    audioVolume: Number($("audioVolume").value) / 100,
    loopAudio: $("loopAudio").checked
  };
}

function updateEstimate() {
  $("durationValue").textContent = `${$("duration").value} s`;
  $("transitionValue").textContent = `${Number($("transition").value).toFixed(1)} s`;
  const count = photos.length;
  $("estimatedLength").textContent = count
    ? formatTime(count * Number($("duration").value))
    : "—";
  $("photoCount").textContent = count
    ? `${count} photo${count === 1 ? "" : "s"}`
    : "No photos selected";
  $("createVideo").disabled = count === 0 || isRendering;
}

function coverRect(image, width, height, scaleBoost = 1) {
  const scale = Math.max(width / image.width, height / image.height) * scaleBoost;
  const w = image.width * scale;
  const h = image.height * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

function containRect(image, width, height, margin = 0.035) {
  const maxW = width * (1 - margin * 2);
  const maxH = height * (1 - margin * 2);
  const scale = Math.min(maxW / image.width, maxH / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

function drawScene(targetCtx, image, settings, alpha = 1) {
  const { width, height } = settings;
  targetCtx.save();
  targetCtx.globalAlpha = alpha;

  if (settings.blurBackdrop) {
    const bg = coverRect(image, width, height, 1.18);
    targetCtx.save();
    targetCtx.filter = `blur(${settings.blurRadius}px) brightness(${settings.brightBackdrop ? 1.32 : 0.95})`;
    targetCtx.drawImage(image, bg.x, bg.y, bg.w, bg.h);
    targetCtx.restore();

    if (settings.brightBackdrop) {
      targetCtx.fillStyle = "rgba(255,255,255,0.10)";
      targetCtx.fillRect(0, 0, width, height);
    }
  } else {
    targetCtx.fillStyle = "#08090c";
    targetCtx.fillRect(0, 0, width, height);
  }

  const fg = containRect(image, width, height);
  targetCtx.filter = "none";
  targetCtx.drawImage(image, fg.x, fg.y, fg.w, fg.h);
  targetCtx.restore();
}

function drawPreview() {
  if (!photos.length) return;
  const files = getSortedFiles();
  const file = files[0];
  decodeImage(file).then(image => {
    const settings = {
      ...currentSettings(),
      width: canvas.width,
      height: canvas.height,
      blurRadius: DEFAULTS.blurRadius
    };
    ctx.fillStyle = "#08090c";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawScene(ctx, image, settings, 1);
    image.close?.();
  }).catch(error => console.warn(`Preview failed for ${file.name}`, error));
}

function setStatus(message) {
  $("statusText").textContent = message;
}

function setProgress(value) {
  const percent = Math.max(0, Math.min(100, value));
  $("progressBar").style.width = `${percent}%`;
  $("progressText").textContent = `${Math.round(percent)}%`;
}

function setBusy(busy) {
  isRendering = busy;
  $("createVideo").disabled = busy || photos.length === 0;
  $("chooseFolder").disabled = busy;
  $("clearPhotos").disabled = busy || photos.length === 0;
  $("stopVideo").disabled = !busy;
  $("stopVideo").textContent = "Stop after current frame";
}

async function loadImages(files) {
  const selected = [...files].filter(file => supportedExtensions.test(file.name));
  photos.splice(0, photos.length, ...selected);
  randomFiles = null;
  $("folderName").textContent = selected.length
    ? `${selected.length} image files selected`
    : "No supported images found.";
  $("emptyState").hidden = selected.length > 0;
  $("clearPhotos").disabled = selected.length === 0 || isRendering;
  updateEstimate();
  drawPreview();
  $("downloadLink").hidden = true;
  $("errorText").textContent = "";
  setProgress(0);
  setStatus(selected.length ? "Ready to create the video." : "Choose a folder containing supported images.");
}

$("chooseFolder").addEventListener("click", () => folderInput.click());

folderInput.addEventListener("change", async (event) => {
  await loadImages(event.target.files);
  folderInput.value = "";
});

$("chooseAudio").addEventListener("click", () => audioInput.click());

audioInput.addEventListener("change", (event) => {
  const files = event.target.files;
  if (files.length > 0) {
    audioFile = files[0];
    $("audioFileName").textContent = `✓ ${audioFile.name}`;
    $("volumeControl").style.display = "";
    $("loopAudioControl").style.display = "";
  }
  audioInput.value = "";
});

$("audioVolume").addEventListener("input", () => {
  $("volumeValue").textContent = `${$("audioVolume").value}%`;
});

$("clearPhotos").addEventListener("click", () => {
  photos.length = 0;
  randomFiles = null;
  audioFile = null;
  $("emptyState").hidden = false;
  $("folderName").textContent = "No folder loaded.";
  $("audioFileName").textContent = "No audio selected";
  $("volumeControl").style.display = "none";
  $("loopAudioControl").style.display = "none";
  ctx.fillStyle = "#08090c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  updateEstimate();
  setStatus("Choose a folder to begin.");
  setProgress(0);
  $("downloadLink").hidden = true;
});

["duration", "transition", "resolution", "fps", "sortOrder", "blurBackdrop", "brightBackdrop", "audioVolume", "loopAudio"]
  .forEach(id => $(id).addEventListener("input", () => {
    if (id === "sortOrder") randomFiles = null;
    updateEstimate();
    if (id === "sortOrder" || id === "blurBackdrop" || id === "brightBackdrop") drawPreview();
  }));

async function decodeFiles(files) {
  const decoded = [];
  for (let i = 0; i < files.length; i++) {
    try {
      const bitmap = await decodeImage(files[i]);
      decoded.push(bitmap);
      setStatus(`Loading photos: ${i + 1} of ${files.length}`);
    } catch (error) {
      console.warn(`Skipping unreadable image: ${files[i].name}`, error);
    }
  }
  return decoded;
}

async function decodeAudio(file) {
  const audioContext = new AudioContext();
  try {
    return await audioContext.decodeAudioData(await file.arrayBuffer());
  } finally {
    audioContext.close();
  }
}

// Builds a volume-scaled chunk of the soundtrack (looped or padded with silence) starting at startSample.
// The last fadeSamples of the total track fade out linearly to silence.
function makeAudioChunk(source, startSample, length, volume, loop, totalSamples, fadeSamples) {
  const chunk = new AudioBuffer({
    length,
    numberOfChannels: source.numberOfChannels,
    sampleRate: source.sampleRate
  });
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const src = source.getChannelData(ch);
    const dst = chunk.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const pos = startSample + i;
      const fade = fadeSamples > 0 ? Math.min(1, (totalSamples - pos) / fadeSamples) : 1;
      const gain = volume * fade;
      if (loop) dst[i] = src[pos % src.length] * gain;
      else if (pos < src.length) dst[i] = src[pos] * gain;
    }
  }
  return chunk;
}

function renderFrame(images, frameIndex, totalFrames, settings) {
  const { width, height, slideSeconds, transitionSeconds, fps } = settings;
  const time = frameIndex / fps;
  const slideIndex = Math.min(images.length - 1, Math.floor(time / slideSeconds));
  const localTime = time - slideIndex * slideSeconds;
  const current = images[slideIndex];

  ctx.fillStyle = "#08090c";
  ctx.fillRect(0, 0, width, height);

  const transitionStart = slideSeconds - transitionSeconds;
  const canTransition = images.length > 1 && transitionSeconds > 0 &&
    localTime >= transitionStart && slideIndex < images.length;

  if (canTransition) {
    const progress = Math.min(1, Math.max(0, (localTime - transitionStart) / transitionSeconds));
    const next = images[(slideIndex + 1) % images.length];
    drawScene(ctx, current, settings, 1 - progress);
    drawScene(ctx, next, settings, progress);
  } else {
    drawScene(ctx, current, settings, 1);
  }
}

async function createMp4() {
  if (!photos.length || isRendering) return;

  const settings = currentSettings();
  const files = getSortedFiles();
  const suggestedName = suggestedVideoName(files);
  stopRequested = false;
  $("errorText").textContent = "";
  $("downloadLink").hidden = true;
  setBusy(true);
  setProgress(0);

  const decodedImages = [];
  let output;
  let saveHandle = null;

  try {
    // Chrome/Edge can stream the MP4 directly to disk, avoiding a large in-memory file.
    // The fallback uses BufferTarget and downloads the finished file as a Blob.
    if ("showSaveFilePicker" in window) {
      saveHandle = await window.showSaveFilePicker({
        suggestedName,
        types: [{ description: "MP4 video", accept: { "video/mp4": [".mp4"] } }]
      });
    }

    setStatus("Decoding selected photographs…");
    const images = await decodeFiles(files);
    decodedImages.push(...images);

    if (!images.length) throw new Error("None of the selected files could be decoded as an image.");

    canvas.width = settings.width;
    canvas.height = settings.height;
    ctx.fillStyle = "#08090c";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const duration = images.length * settings.slideSeconds;
    const totalFrames = Math.ceil(duration * settings.fps);

    const target = saveHandle
      ? new StreamTarget(await saveHandle.createWritable())
      : new BufferTarget();

    output = new Output({
      format: new Mp4OutputFormat({ fastStart: saveHandle ? false : "in-memory" }),
      target
    });

    const videoSource = new CanvasSource(canvas, {
      codec: "avc",
      quality: new Quality({ bitrate: settings.bitrate })
    });

    output.addVideoTrack(videoSource, { frameRate: settings.fps });

    let audioSource = null;
    let soundtrack = null;
    let audioSamplesWritten = 0;
    let totalAudioSamples = 0;
    let fadeAudioSamples = 0;
    if (audioFile) {
      setStatus("Decoding audio…");
      try {
        soundtrack = await decodeAudio(audioFile);
      } catch (error) {
        throw new Error(`Could not decode the audio file: ${error?.message || error}`);
      }
      audioSource = new AudioBufferSource({ codec: "aac", bitrate: 192_000 });
      output.addAudioTrack(audioSource);
      totalAudioSamples = Math.ceil(duration * soundtrack.sampleRate);
      fadeAudioSamples = Math.floor(Math.min(settings.audioFadeSeconds, duration) * soundtrack.sampleRate);
    }

    await output.start();

    for (let frame = 0; frame < totalFrames; frame++) {
      if (stopRequested) break;

      renderFrame(images, frame, totalFrames, settings);
      const timestamp = frame / settings.fps;
      const frameDuration = 1 / settings.fps;
      await videoSource.add(timestamp, frameDuration);

      // Feed audio in one-second chunks, staying about a second ahead of the video.
      while (audioSource && audioSamplesWritten < totalAudioSamples &&
             audioSamplesWritten / soundtrack.sampleRate < timestamp + 1) {
        const length = Math.min(soundtrack.sampleRate, totalAudioSamples - audioSamplesWritten);
        await audioSource.add(makeAudioChunk(
          soundtrack, audioSamplesWritten, length, settings.audioVolume, settings.loopAudio,
          totalAudioSamples, fadeAudioSamples
        ));
        audioSamplesWritten += length;
      }

      if (frame % Math.max(1, Math.floor(settings.fps / 2)) === 0 || frame === totalFrames - 1) {
        setProgress(((frame + 1) / totalFrames) * 100);
        setStatus(`Encoding frame ${frame + 1} of ${totalFrames}…`);
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
    }

    if (stopRequested) {
      await output.cancel();
      setStatus("Stopped. The incomplete output was discarded.");
      setProgress(0);
      return;
    }

    setStatus("Finalizing MP4…");
    await output.finalize();

    if (saveHandle) {
      setProgress(100);
      setStatus(`Video saved as ${saveHandle.name}.`);
    } else {
      const buffer = output.target.buffer;
      if (!buffer) throw new Error("The MP4 encoder returned an empty output buffer.");

      const blob = new Blob([buffer], { type: "video/mp4" });
      const url = URL.createObjectURL(blob);
      const link = $("downloadLink");
      link.href = url;
      link.download = suggestedName;
      link.textContent = `Download ${suggestedName} (${(blob.size / (1024 * 1024)).toFixed(1)} MB)`;
      link.hidden = false;

      setProgress(100);
      setStatus("Video created successfully. Use the download link below.");
    }
  } catch (error) {
    console.error(error);
    $("errorText").textContent = error?.message || String(error);
    setStatus("Video creation failed.");
  } finally {
    decodedImages.forEach(image => image.close?.());
    // Mediabunny releases its encoder resources when the output is finalized or canceled.
    setBusy(false);
    updateEstimate();
  }
}

$("createVideo").addEventListener("click", createMp4);
$("stopVideo").addEventListener("click", () => {
  stopRequested = true;
  setStatus("Stopping after the current frame…");
});

updateEstimate();
ctx.fillStyle = "#08090c";
ctx.fillRect(0, 0, canvas.width, canvas.height);
