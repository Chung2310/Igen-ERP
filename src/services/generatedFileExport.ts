import * as XLSX from "xlsx";
import { resourceService } from "./resourceService";

const workbookMimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function saveGeneratedBlobToDrive(blob: Blob, fileName: string, sourceModule: string): Promise<void> {
  await resourceService.saveGeneratedFile(blob, fileName, sourceModule);
}

export async function downloadGeneratedBlob(blob: Blob, fileName: string, sourceModule: string): Promise<void> {
  await saveGeneratedBlobToDrive(blob, fileName, sourceModule);
  downloadSavedBlob(blob, fileName);
}

export function downloadSavedBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

export async function downloadGeneratedDataUrl(dataUrl: string, fileName: string, sourceModule: string): Promise<void> {
  const response = await fetch(dataUrl);
  if (!response.ok) throw new Error("Không thể đọc tệp được tạo.");
  await downloadGeneratedBlob(await response.blob(), fileName, sourceModule);
}

export async function downloadGeneratedWorkbook(workbook: XLSX.WorkBook, fileName: string, sourceModule: string): Promise<void> {
  const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  await downloadGeneratedBlob(new Blob([bytes], { type: workbookMimeType }), fileName, sourceModule);
}
