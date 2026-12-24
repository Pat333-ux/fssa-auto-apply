
import { z } from "zod";

export const NotificationChannelSchema = z.enum([
  "PORTAL",
  "EMAIL",
  "SMS",
  "VOICE",
  "POSTAL_MAIL",
]);

export const NotificationCategorySchema = z.enum([
  "APPLICATION_UPDATES",
  "BENEFIT_STATUS",
  "DOCUMENT_REQUESTS",
  "RECERTIFICATION",
  "PAYMENT_NOTICES",
  "APPEAL_UPDATES",
  "HEARING_NOTICES",
  "CASEWORKER_MESSAGES",
  "SERVICE_REFERRALS",
  "SECURITY_ALERTS",
  "GENERAL_ANNOUNCEMENTS",
]);

export const NotificationFrequencySchema = z.enum([
  "IMMEDIATE",
  "DAILY_DIGEST",
  "WEEKLY_DIGEST",
]);

export const NotificationLanguageSchema = z.string()
  .trim()
  .min(2)
  .max(35)
  .regex(
    /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/,
    "Use a valid language tag such as en or en-US.",
  );

export const NotificationQuietHoursSchema = z.object({
  enabled: z.boolean(),
  startTime: z.string().regex(
    /^([01]\d|2[0-3]):[0-5]\d$/,
    "Use 24-hour HH:MM format.",
  ),
  endTime: z.string().regex(
    /^([01]\d|2[0-3]):[0-5]\d$/,
    "Use 24-hour HH:MM format.",
  ),
  timeZone: z.string().trim().min(1).max(100),
});

export const NotificationCategoryPreferenceSchema = z.object({
  category: NotificationCategorySchema,
  enabled: z.boolean(),
  channels: z.array(NotificationChannelSchema).min(1).max(5),
  frequency: NotificationFrequencySchema,
});

export const NotificationPreferencesSchema = z.object({
  preferenceId: z.string().trim().min(1).max(128),
  residentId: z.string().trim().min(1).max(128),
  language: NotificationLanguageSchema,
  preferredChannels: z.array(NotificationChannelSchema).min(1).max(5),
  categoryPreferences: z.array(
    NotificationCategoryPreferenceSchema,
  ).max(50),
  quietHours: NotificationQuietHoursSchema,
  accessibilityNotes: z.string().trim().max(2000).nullable(),
  emailAddressReference: z.string().trim().max(256).nullable(),
  phoneNumberReference: z.string().trim().max(256).nullable(),
  postalAddressReference: z.string().trim().max(256).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  version: z.number().int().positive(),
}).superRefine((preferences, context) => {
  const categories = preferences.categoryPreferences.map(
    (preference) => preference.category,
  );

  if (new Set(categories).size !== categories.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["categoryPreferences"],
      message: "Each notification category may appear only once.",
    });
  }

  if (
    new Set(preferences.preferredChannels).size !==
    preferences.preferredChannels.length
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["preferredChannels"],
      message: "Preferred channels must be unique.",
    });
  }

  for (const preference of preferences.categoryPreferences) {
    if (
      new Set(preference.channels).size !==
      preference.channels.length
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["categoryPreferences"],
        message: `Channels for ${preference.category} must be unique.`,
      });
    }
  }
});

export const UpdateNotificationPreferencesSchema = z.object({
  language: NotificationLanguageSchema.optional(),
  preferredChannels: z.array(NotificationChannelSchema)
    .min(1)
    .max(5)
    .optional(),
  categoryPreferences: z.array(
    NotificationCategoryPreferenceSchema,
  ).max(50).optional(),
  quietHours: NotificationQuietHoursSchema.optional(),
  accessibilityNotes: z.string().trim().max(2000).nullable().optional(),
  emailAddressReference: z.string().trim().max(256).nullable().optional(),
  phoneNumberReference: z.string().trim().max(256).nullable().optional(),
  postalAddressReference: z.string().trim().max(256).nullable().optional(),
  expectedVersion: z.number().int().positive(),
}).strict().superRefine((request, context) => {
  const fields = [
    "language",
    "preferredChannels",
    "categoryPreferences",
    "quietHours",
    "accessibilityNotes",
    "emailAddressReference",
    "phoneNumberReference",
    "postalAddressReference",
  ] as const;

  if (!fields.some((field) => request[field] !== undefined)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "At least one preference field must be supplied.",
    });
  }
});

export const NotificationPreferenceActorSchema = z.object({
  actorId: z.string().trim().min(1).max(128),
  role: z.enum([
    "resident",
    "authorized_representative",
    "case_worker",
    "agency_worker",
    "agency_admin",
    "system",
  ]),
  residentId: z.string().trim().min(1).max(128),
});

export const NotificationPreferenceActionSchema = z.enum([
  "VIEW",
  "UPDATE",
  "ADMINISTER",
]);

export type NotificationPreferences = z.infer<
  typeof NotificationPreferencesSchema
>;

export type UpdateNotificationPreferences = z.infer<
  typeof UpdateNotificationPreferencesSchema
>;

export type NotificationPreferenceActor = z.infer<
  typeof NotificationPreferenceActorSchema
>;

export type NotificationPreferenceAction = z.infer<
  typeof NotificationPreferenceActionSchema
>;

const PREFERENCE_ACTION_ROLES: Record<
  NotificationPreferenceAction,
  string[]
> = {
  VIEW: [
    "resident",
    "authorized_representative",
    "case_worker",
    "agency_worker",
    "agency_admin",
    "system",
  ],
  UPDATE: ["resident", "authorized_representative"],
  ADMINISTER: ["agency_admin", "system"],
};

export function evaluateNotificationPreferenceAccess(
  actor: NotificationPreferenceActor,
  action: NotificationPreferenceAction,
  targetResidentId: string,
): boolean {
  if (actor.residentId !== targetResidentId) {
    return false;
  }

  return PREFERENCE_ACTION_ROLES[action].includes(actor.role);
}

export function createDefaultNotificationPreferences(input: {
  preferenceId: string;
  residentId: string;
  now: string;
  language?: string;
  timeZone: string;
}): NotificationPreferences {
  return NotificationPreferencesSchema.parse({
    preferenceId: input.preferenceId,
    residentId: input.residentId,
    language: input.language ?? "en",
    preferredChannels: ["PORTAL"],
    categoryPreferences: [],
    quietHours: {
      enabled: false,
      startTime: "21:00",
      endTime: "08:00",
      timeZone: input.timeZone,
    },
    accessibilityNotes: null,
    emailAddressReference: null,
    phoneNumberReference: null,
    postalAddressReference: null,
    createdAt: input.now,
    updatedAt: input.now,
    version: 1,
  });
}
