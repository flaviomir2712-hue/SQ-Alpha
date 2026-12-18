// Limits per-context — change here, applies everywhere.
const LIMITS = {
  profile: { maxSide: 512,  quality: 0.85 },   // small avatar
  event:   { maxSide: 1600, quality: 0.85 },   // portada grande
  chat:    { maxSide: 1280, quality: 0.82 },   // foto en chat
};

const API = import.meta.env.VITE_BACKEND_URL;

// Compresses with a canvas and returns a base64 dataURL.
// Handles files up to ~25 MB (the browser can read them).
// After compression a 4MB iPhone photo → ~250 KB.
export const compressImage = (file, kind = "chat") =>
  new Promise((resolve, reject) => {
    const cfg = LIMITS[kind] || LIMITS.chat;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      const max = cfg.maxSide;
      if (width > height && width > max) {
        height = Math.round((height * max) / width); width = max;
      } else if (height > max) {
        width = Math.round((width * max) / height); height = max;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", cfg.quality));
    };
    img.onerror = reject;
    img.src = url;
  });

// ─────────────────────────────────────────────────────────────
// Batch 7V — Cloudinary. The base64 dataURL used to be stored
// STRAIGHT in the database and came back in full in every API
// response (a GET /events with photos weighed megabytes). It's now
// uploaded once to the backend (POST /api/upload → Cloudinary) and
// the database stores only the hosted URL (~100 bytes, served by a
// CDN with caching).
//
// Authentication (httpOnly cookie + X-CSRF-TOKEN) is added by the
// global fetch patch (services/auth.js).
// ─────────────────────────────────────────────────────────────

// Uploads an already-prepared dataURL. kind ∈ profile | event | chat | audio.
// Returns the hosted URL. Throws if the backend can't upload.
export const uploadMedia = async (dataUrl, kind = "chat") => {
  const res = await fetch(`${API}/api/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data_url: dataUrl, kind }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.msg || `Upload failed (${res.status})`);
  return data.url;
};

// Convenience for images: compress with a canvas and upload in one step.
// If the upload fails (e.g. CLOUDINARY_URL not configured), returns
// the compressed base64 as a fallback — the app keeps working in
// legacy mode, just without the optimisation.
export const compressAndUpload = async (file, kind = "chat") => {
  const dataUrl = await compressImage(file, kind);
  try {
    return await uploadMedia(dataUrl, kind);
  } catch (err) {
    console.warn("[uploadImage] Cloudinary upload failed, using base64 fallback:", err?.message);
    return dataUrl;
  }
};

