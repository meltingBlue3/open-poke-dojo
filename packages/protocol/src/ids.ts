import { z } from "zod";
export const Id = z.string().trim().min(1);
export const TrainerIdSchema = z.string().regex(/^#OPD-[A-Z0-9]{4}$/);
