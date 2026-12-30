// Check both the document type and the issuing body's code. A ministry may
// be the drafter. Never infer an issuer from a citation in body text.
// https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/4/64_2025_qh15.signed.pdf#page=2
export function verifiedAuthority(symbol = "", title = "") {
  const number = symbol.trim().match(/^(?:(?:bộ luật|luật|nghị quyết)\s+(?:số\s*:?\s*)?)?(\d{1,4}\/\d{4}\/QH\d{1,2})$/iu);
  if (!number || !/^(?:bộ luật|luật|nghị quyết)\s/iu.test(title.trim())) return;
  const cited = title.match(/\b\d+\/\d{4}\/QH\d+\b/giu);
  if (cited && !cited.some((value) => value.toUpperCase() === number[1].toUpperCase())) return;
  return { issuingAuthority: "Quốc hội", jurisdiction: "central" } as const;
}
