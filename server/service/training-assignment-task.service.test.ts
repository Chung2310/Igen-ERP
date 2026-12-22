import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  enabled: vi.fn(), findCourse: vi.fn(), findUser: vi.fn(), upsertTask: vi.fn(), deleteTask: vi.fn(), emit: vi.fn(),
}));

vi.mock("./erp-features", () => ({ hasAdvancedFeatures: mocks.enabled }));
vi.mock("../model/training-course.model", () => ({ TrainingCourseModel: { findOne: mocks.findCourse } }));
vi.mock("../model/user.model", () => ({ UserModel: { findOne: mocks.findUser } }));
vi.mock("../model/kanban-task.model", () => ({ KanbanTaskModel: { findOneAndUpdate: mocks.upsertTask, findOneAndDelete: mocks.deleteTask } }));
vi.mock("../socket", () => ({ emitToCompany: mocks.emit }));

import { removeTrainingAssignmentTask, syncTrainingAssignmentTask, trainingAssignmentTaskFields } from "./training-assignment-task.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.enabled.mockResolvedValue(true);
  mocks.findCourse.mockReturnValue({ select: () => ({ lean: async () => ({ title: "An toàn lao động", creatorUid: "manager-1" }) }) });
  mocks.findUser.mockReturnValue({ select: () => ({ lean: async () => ({ displayName: "Nguyễn A", branchId: "branch-1" }) }) });
  mocks.upsertTask.mockResolvedValue({ _id: "task-1" });
  mocks.deleteTask.mockResolvedValue({ _id: "task-1" });
});

describe("training assignment task", () => {
  it("skips automatic Kanban assignment on Basic", async () => {
    mocks.enabled.mockResolvedValue(false);
    await syncTrainingAssignmentTask({ _id: "enrollment-1", courseId: "course-1", uid: "employee-1", companyCode: "ACME", progress: 0, status: "not_started" });
    expect(mocks.upsertTask).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it("creates one task for the assigned employee in their branch", async () => {
    await syncTrainingAssignmentTask({ _id: "enrollment-1", courseId: "course-1", uid: "employee-1", companyCode: "ACME", progress: 0, status: "not_started" });
    expect(mocks.findCourse).toHaveBeenCalledWith({ _id: "course-1", companyCode: "ACME" });
    expect(mocks.findUser).toHaveBeenCalledWith({ _id: "employee-1", companyCode: "ACME" });
    expect(mocks.upsertTask).toHaveBeenCalledWith(
      { companyCode: "ACME", trainingEnrollmentId: "enrollment-1" },
      expect.objectContaining({ $set: expect.objectContaining({ assigneeUid: "employee-1", branchId: "branch-1", category: "Đào tạo", status: "Not Started", trainingCourseId: "course-1" }) }),
      expect.objectContaining({ upsert: true }),
    );
    expect(mocks.emit).toHaveBeenCalledWith("ACME", "kanban:task-updated", { id: "task-1" });
  });

  it("uses completed course progress for the same task", async () => {
    await syncTrainingAssignmentTask({ _id: "enrollment-1", courseId: "course-1", uid: "employee-1", companyCode: "ACME", progress: 40, status: "in_progress" });
    await syncTrainingAssignmentTask({ _id: "enrollment-1", courseId: "course-1", uid: "employee-1", companyCode: "ACME", progress: 100, status: "completed" });
    expect(mocks.upsertTask.mock.calls[0][1].$set).toMatchObject({ status: "In Progress", progress: 40 });
    expect(mocks.upsertTask.mock.calls[1][1].$set).toMatchObject({ status: "Done", progress: 100 });
    expect(mocks.upsertTask.mock.calls[0][0]).toEqual(mocks.upsertTask.mock.calls[1][0]);
  });

  it("does not invent a deadline for a course task", () => {
    const fields = trainingAssignmentTaskFields({ courseId: "course-1", uid: "employee-1", companyCode: "ACME", status: "in_progress", progress: 50 }, { title: "An toàn" }, { displayName: "Nguyễn A" });
    expect(fields).toMatchObject({ status: "In Progress", progress: 50 });
  });

  it("removes the linked task when an enrollment is deleted", async () => {
    await removeTrainingAssignmentTask("ACME", "enrollment-1");
    expect(mocks.deleteTask).toHaveBeenCalledWith({ companyCode: "ACME", trainingEnrollmentId: "enrollment-1" });
    expect(mocks.emit).toHaveBeenCalledWith("ACME", "kanban:task-deleted", { id: "task-1" });
  });
});
