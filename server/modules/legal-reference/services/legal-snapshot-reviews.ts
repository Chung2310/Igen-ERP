// Publication data, not routing rules. Only these exact snapshot articles
// were reviewed against the listed consolidations; other articles stay blocked.
export type SnapshotReview = {
  id:string; symbol:string; page:number; line:number; sha256:string; articles:string[];
  effectiveDate:string; issuingAuthority:string; jurisdiction:string;
};
export const snapshotReviews:SnapshotReview[]=[
  // 18/VBHN-VPQH (Feb 2026) and 221/2026/VBHN-LQ-VPQH, pp. 41, 44–45.
  // https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/12/221-vbhn-vpqh.signed.pdf
  {
    id:"139264",symbol:"45/2019/QH14",page:109,line:245,
    sha256:"f0568a45563c8d179f0daa7bd5ec7b360c5926d7953921933ece36e31e223e23",
    effectiveDate:"2021-01-01",issuingAuthority:"Quốc hội",jurisdiction:"central",
    articles:["Điều 105","Điều 113","Điều 114","Điều 115"],
  },
];
export const reviewById=new Map(snapshotReviews.map(r=>[r.id,r]));
