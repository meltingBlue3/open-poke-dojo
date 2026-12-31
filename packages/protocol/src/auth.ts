import { z } from "zod";
import { Id, TrainerIdSchema } from "./ids.js";
export { Id, TrainerIdSchema };
export const AvatarAttributeSchema = z.enum([
  "grass",
  "fire",
  "water",
  "lightning",
  "psychic",
  "fighting",
  "dark",
  "metal",
  "fairy",
  "dragon",
  "colorless",
]);
export const CosmeticsSchema = z.strictObject({ cardBackId: Id, playmatId: Id, coinId: Id });
export const UserSettingsSchema = z.strictObject({
  animationSpeed: z.number().positive(),
  dragSensitivity: z.number().positive(),
  // Older stored profiles may still carry this retired preference.
  autoSkip: z.boolean().optional(),
  hoverPreview: z.boolean(),
  volume: z.number().min(0).max(1),
  allowInvites: z.boolean(),
});
export const OnboardingStep1RequestSchema = z.strictObject({
  nickname: Id.max(24),
  avatar: AvatarAttributeSchema,
});
export const TrainerProfileSchema = OnboardingStep1RequestSchema.extend({
  trainerId: TrainerIdSchema,
  cosmetics: CosmeticsSchema,
  settings: UserSettingsSchema,
  defaultDeckId: Id.nullable(),
  guest: z.boolean(),
  onboarded: z.boolean().optional(),
});
export const LoginRequestSchema = z.strictObject({
  email: z.string().email(),
  password: z.string().min(1),
});
export const RegisterRequestSchema = LoginRequestSchema.extend({ password: z.string().min(8) });
export const ChangePasswordRequestSchema = z.strictObject({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});
export const DeleteAccountRequestSchema = z.strictObject({
  password: z.string().min(1),
});
export const AuthResponseSchema = z.strictObject({
  token: Id,
  profile: TrainerProfileSchema.nullable(),
});
export const LoginResponseSchema = AuthResponseSchema,
  RegisterResponseSchema = AuthResponseSchema,
  OnboardingStep1ResponseSchema = TrainerProfileSchema,
  LogoutResponseSchema = z.strictObject({ ok: z.literal(true) }),
  ChangePasswordResponseSchema = z.strictObject({ ok: z.literal(true) }),
  DeleteAccountResponseSchema = z.strictObject({ deleted: z.literal(true) });
export type TrainerProfile = z.infer<typeof TrainerProfileSchema>;
