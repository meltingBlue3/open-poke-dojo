import { z } from "zod";
export const Id = z.string().trim().min(1);
export const TrainerIdSchema = z.string().regex(/^#OPD-[A-Z0-9]{4}$/);
export const AvatarAttributeSchema = z.enum([
  "grass",
  "fire",
  "water",
  "lightning",
  "psychic",
  "dark",
]);
export const CosmeticsSchema = z.strictObject({ cardBackId: Id, playmatId: Id, coinId: Id });
export const UserSettingsSchema = z.strictObject({
  animationSpeed: z.number().positive(),
  dragSensitivity: z.number().positive(),
  autoSkip: z.boolean(),
  hoverPreview: z.boolean(),
  volume: z.number().min(0).max(1),
  allowInvites: z.boolean(),
});
export const OnboardingStep1RequestSchema = z.strictObject({
  nickname: Id.max(24),
  avatar: AvatarAttributeSchema,
});
export const OnboardingStep2RequestSchema = z.strictObject({
  deckId: z.enum(["deck-charizard-ex", "deck-gardevoir-ex", "deck-iron-thorns-ex"]),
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
export const GuestRequestSchema = z.strictObject({});
export const AuthResponseSchema = z.strictObject({
  token: Id,
  profile: TrainerProfileSchema.nullable(),
});
export const LoginResponseSchema = AuthResponseSchema,
  RegisterResponseSchema = AuthResponseSchema,
  GuestResponseSchema = AuthResponseSchema,
  OnboardingStep1ResponseSchema = TrainerProfileSchema,
  OnboardingStep2ResponseSchema = TrainerProfileSchema;
export type TrainerProfile = z.infer<typeof TrainerProfileSchema>;
