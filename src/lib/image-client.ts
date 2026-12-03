export function resizeImageFileToDataUrl(
  file: File,
  options?: {
    maxDim?: number;
    mimeType?: "image/jpeg" | "image/webp" | "image/png";
    quality?: number;
  }
): Promise<string> {
  const maxDim = options?.maxDim ?? 640;
  const mimeType = options?.mimeType ?? "image/jpeg";
  const quality = options?.quality ?? 0.78;

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () =>
        reject(new Error("File gambar tidak valid atau rusak"));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Browser tidak mendukung pemrosesan gambar"));
          return;
        }
        if (mimeType === "image/jpeg") {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL(mimeType, quality);
        if (dataUrl.length > 480_000) {
          resolve(canvas.toDataURL("image/jpeg", 0.65));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
