import { expect, test } from "vitest";
import { patchSchema } from "../src/shared/questionnaire";

const valid = (step: string, data: unknown) =>
  patchSchema.safeParse({ version: 1, step, data }).success;

test.each([89.9,243.1,170.55,"170",NaN,Infinity,null,[170]])("拒绝非法身高 %j", heightCm => {
  expect(valid("height", { heightCm })).toBe(false);
});
test.each([90,170.5,243])("接受合法身高 %s", heightCm => {
  expect(valid("height", { heightCm })).toBe(true);
});
test("拒绝跨步骤与额外字段", () => {
  expect(valid("age", { heightCm: 170 })).toBe(false);
  expect(valid("age", { age: 32, gender: "male" })).toBe(false);
});
test("附加目标允许省略，禁止重复", () => {
  const primaryGoal = "lose_weight";
  expect(valid("goal", { primaryGoal })).toBe(true);
  expect(valid("goal", { primaryGoal, secondaryGoals: ["better_sleep","better_sleep"] })).toBe(false);
});

test.each([17, 101, 18.5, "32", true, null])("拒绝非法年龄 %j", age => {
  expect(valid("age", { age })).toBe(false);
});
test.each([24.9, 300.1, 65.55, -65, "65", Infinity])("两种体重均拒绝 %j", kg => {
  expect(valid("weight", { currentWeightKg: kg })).toBe(false);
  expect(valid("target_weight", { targetWeightKg: kg })).toBe(false);
});
test("闭区间端点与合法枚举", () => {
  for (const age of [18,100]) expect(valid("age", { age })).toBe(true);
  for (const kg of [25, 65.1, 300]) {
    expect(valid("weight", { currentWeightKg: kg })).toBe(true);
    expect(valid("target_weight", { targetWeightKg: kg })).toBe(true);
  }
  expect(valid("gender", { gender: "female" })).toBe(true);
  expect(valid("activity", { activityLevel: "weekly" })).toBe(false);
  expect(valid("activity", { activityLevel: "light" })).toBe(true);
});
