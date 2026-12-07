import { expect, it } from "vitest";
import { initialForm } from "./forms";

it("prefills a saved goal deadline from the API date so it can be edited", () => {
  const form = initialForm("goals", {
    title: "Giảm mỡ 3 kg",
    deadline: "2027-02-01T00:00:00.000Z",
  });

  expect(form.deadline).toBe("2027-02-01");
  expect(form.title).toBe("Giảm mỡ 3 kg");
});
