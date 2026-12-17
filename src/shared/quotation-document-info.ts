export const documentInfoGroups = [
  { title: "Bên A · Khách hàng", fields: [
    ["customerName", "Tên khách hàng", true],
    ["customerRepresentative", "Người đại diện bên A", true],
    ["customerAddress", "Địa chỉ bên A", true],
    ["customerTaxId", "Mã số thuế bên A", false],
    ["customerPhone", "Điện thoại bên A", false],
    ["customerEmail", "Email bên A", false],
  ] },
  { title: "Bên B · Đơn vị thực hiện", fields: [
    ["companyName", "Tên doanh nghiệp", false],
    ["companyRepresentative", "Người đại diện bên B", false],
    ["companyAddress", "Địa chỉ bên B", false],
    ["companyTaxId", "Mã số thuế bên B", false],
    ["companyPhone", "Điện thoại bên B", false],
    ["companyEmail", "Email bên B", false],
  ] },
  { title: "Công trình / dự án", fields: [
    ["projectName", "Tên công trình / dự án", true],
    ["projectAddress", "Địa điểm thực hiện", true],
  ] },
] as const;

export type DocumentInfo = Record<typeof documentInfoGroups[number]["fields"][number][0], string>;

export const documentInfoKeys = documentInfoGroups.flatMap(group => group.fields.map(field => field[0]));
