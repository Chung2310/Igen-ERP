import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { getAllowedStudentTabSlugs } from "./studentTabPermissions";

test("customer services are no longer a standalone management tab", () => {
  assert.ok(!getAllowedStudentTabSlugs(["people:manage"], "customer").includes("khoa-hoc"));
});

test("umbrella read keeps all operational tabs visible", () => {
  const tabs = getAllowedStudentTabSlugs(["people:read"], "student");
  assert.deepEqual(tabs, ["khoa-hoc", "lop-hoc", "chat-luong-hoc-vien", "lo-trinh-va-cho-lop", "bao-luu-hoc-lai", "hoc-vien", "hoc-phi", "lich-thi", "phong-hoc", "tai-nguyen"]);
});

test("umbrella manage keeps all operational tabs visible", () => {
  const tabs = getAllowedStudentTabSlugs(["people:manage"], "student");
  assert.deepEqual(tabs, ["khoa-hoc", "lop-hoc", "chat-luong-hoc-vien", "lo-trinh-va-cho-lop", "bao-luu-hoc-lai", "hoc-vien", "hoc-phi", "lich-thi", "phong-hoc", "tai-nguyen"]);
});

test("worker preset hides student-only tabs", () => {
  assert.deepEqual(getAllowedStudentTabSlugs(["people:read"], "worker"), ["khoa-hoc", "bao-luu-hoc-lai", "hoc-vien"]);
});

test("the integrated overview is not repeated in student module tabs", () => {
  assert.equal(getAllowedStudentTabSlugs(["people:read"], "student").some((slug) => (slug as string) === "tong-quan"), false);
  assert.deepEqual(
    getAllowedStudentTabSlugs(["people:read", "people:manage"], "student", "teacher"),
    ["khoa-hoc", "lop-hoc", "chat-luong-hoc-vien", "hoc-vien", "lich-thi", "tai-nguyen"],
  );
});

test("SMTP settings do not hard-code admin role", () => {
  const source = fs.readFileSync("src/components/settings/ErpConfigTab.tsx", "utf8");
  assert.match(source, /settings:manage/);
  assert.doesNotMatch(source, /activeTab === "companyModules" && userProfile\?\.role === "admin"/);
});

test("enabled modules overview section is removed from ERP config tab", () => {
  const tab = fs.readFileSync("src/components/settings/ErpConfigTab.tsx", "utf8");
  assert.doesNotMatch(tab, /<StudentManagementErpSettings\s*\/>/);
});
