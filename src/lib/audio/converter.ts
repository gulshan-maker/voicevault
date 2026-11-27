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
