"use client";

export function triggerBlobDownload(
  bytes: Uint8Array,
  mimeType: string,
  filename: string
): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 5000);
}

export async function convertAudioViaServer(
  bytes: Uint8Array,
  originalFilename: string,
  mimeType: string,
  target: "mp3" | "m4a",
  downloadName?: string
): Promise<{ outputBytes: Uint8Array; mimeType: string }> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const file = new File([copy], originalFilename, { type: mimeType });

  const formData = new FormData();
  formData.append("file", file);
  formData.append("target", target);
  if (downloadName) {
    formData.append("downloadName", downloadName);
  }

  const response = await fetch("/api/audio/convert", {
    method: "POST",
    headers: {
      "X-VoiceVault-Request": "1",
    },
    body: formData,
  });

  if (!response.ok) {
    let message = "Audio conversion failed.";
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(message);
  }

  const buf = await response.arrayBuffer();
  return {
    outputBytes: new Uint8Array(buf),
    mimeType: target === "mp3" ? "audio/mpeg" : "audio/mp4",
  };
}

let cachedShareSupport: boolean | null = null;

export function canShareAudioFiles(): boolean {
  if (cachedShareSupport !== null) return cachedShareSupport;
  if (
    typeof navigator === "undefined" ||
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function" ||
    typeof File === "undefined"
  ) {
    cachedShareSupport = false;
    return false;
  }

  try {
    const probe = new File([new Uint8Array([0])], "probe.mp3", {
      type: "audio/mpeg",
    });
    cachedShareSupport = Boolean(navigator.canShare({ files: [probe] }));
  } catch {
    cachedShareSupport = false;
  }
  return cachedShareSupport;
}

export async function shareAudioFile(
  bytes: Uint8Array,
  mimeType: string,
  filename: string,
  title?: string
): Promise<"shared" | "cancelled" | "unsupported"> {
  if (!canShareAudioFiles()) return "unsupported";

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const file = new File([copy], filename, { type: mimeType });

  try {
    await navigator.share({
      title: title ?? filename,
      files: [file],
    });
    return "shared";
  } catch (err) {
    if (err && typeof err === "object" && "name" in err && err.name === "AbortError") {
      return "cancelled";
    }
    throw err;
  }
}
