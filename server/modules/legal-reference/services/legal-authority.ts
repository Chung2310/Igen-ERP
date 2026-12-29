// APIBox and the July snapshot both list the drafting ministry for this law.
// Require the exact source ID and symbol before overriding any agency metadata.
// https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/01/luat135-2025.pdf
export function verifiedAuthority(id?: string, symbol?: string) {
  if (id === "185659" && symbol === "135/2025/QH15") {
    return { issuingAuthority: "Quốc hội", jurisdiction: "central" } as const;
  }
}
