import { expect, test } from "vitest";
import { stepsFor, submitSchema, targetAfterEdit } from "../src/shared/questionnaire";
import { GET } from "../src/app/api/health/route";

test("维持时跳题，再切回增重恢复目标题并清空派生值", () => {
  expect(stepsFor("maintain_weight")).toEqual(["goal","gender","age","height","weight","activity"]);
  expect(stepsFor("gain_weight")[5]).toBe("target_weight");
  expect(targetAfterEdit("maintain_weight","gain_weight",65,65)).toBeNull();
});
test("维持时跟随体重变化，允许先选目标", () => {
  expect(targetAfterEdit(undefined,"maintain_weight",null,60)).toBeNull();
  expect(targetAfterEdit("maintain_weight","maintain_weight",64,65)).toBe(64);
  expect(targetAfterEdit(undefined,"lose_weight",65,60)).toBe(60);
});
test.each([{}, {version:"1"}, {version:0}, {version:1.2}, {version:1,admin:true}])("拒绝非法提交 %j", body => {
  expect(submitSchema.safeParse(body).success).toBe(false);
});
test("接受正整数版本", () => expect(submitSchema.parse({version:8})).toEqual({version:8}));
test("服务存活", async () => expect(await GET().json()).toEqual({status:"ok"}));
