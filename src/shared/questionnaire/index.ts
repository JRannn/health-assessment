import { z } from "zod";

export const goalSchema = z.enum(["lose_weight", "maintain_weight", "gain_weight"]);
export type Goal = z.infer<typeof goalSchema>;
export const steps = ["goal", "gender", "age", "height", "weight", "target_weight", "activity"] as const;
export type Step = typeof steps[number];

export function stepsFor(goal?: Goal): readonly Step[] {
  return goal === "maintain_weight" ? steps.filter(step => step !== "target_weight") : steps;
}

export function targetAfterEdit(previous: Goal | undefined, goal: Goal | undefined,
  weight: number | null, target: number | null) {
  if (goal === "maintain_weight") return weight;
  return previous === "maintain_weight" ? null : target;
}

export const submitSchema = z.strictObject({ version: z.number().int().positive() });


const secondary = z.enum([
  "improve_posture", "build_strength", "boost_energy", "better_sleep", "healthy_diet",
]);
const weight = z.number().min(25).max(300).multipleOf(0.1);
const fields = {
  goal: z.strictObject({
    primaryGoal: goalSchema,
    secondaryGoals: z.array(secondary).max(3)
      .refine(items => new Set(items).size === items.length).default([]),
  }),
  gender: z.strictObject({ gender: z.enum(["female", "male"]) }),
  age: z.strictObject({ age: z.number().int().min(18).max(100) }),
  height: z.strictObject({ heightCm: z.number().min(90).max(243).multipleOf(0.1) }),
  weight: z.strictObject({ currentWeightKg: weight }),
  target_weight: z.strictObject({ targetWeightKg: weight }),
  activity: z.strictObject({
    activityLevel: z.enum(["sedentary", "light", "moderate", "active", "very_active"]),
  }),
} satisfies Record<Step, z.ZodType>;

function patchFor<S extends Step>(step: S) {
  return z.strictObject({ ...submitSchema.shape, step: z.literal(step), data: fields[step] });
}

export const patchSchema = z.discriminatedUnion("step", [
  patchFor("goal"), patchFor("gender"), patchFor("age"), patchFor("height"),
  patchFor("weight"), patchFor("target_weight"), patchFor("activity"),
]);
export type Patch = z.infer<typeof patchSchema>;

// Complete, normalized answers passed to the evaluator after draft validation.
export const assessmentInputSchema = z.strictObject({
  ...fields.goal.shape, ...fields.gender.shape, ...fields.age.shape,
  ...fields.height.shape, ...fields.weight.shape, ...fields.target_weight.shape,
  ...fields.activity.shape,
});
export type AssessmentInput = z.input<typeof assessmentInputSchema>;
