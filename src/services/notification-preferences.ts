
import { z } from "zod";

import {
  NotificationPreferencesSchema,
  UpdateNotificationPreferencesSchema,
  NotificationPreferenceActorSchema,
  evaluateNotificationPreferenceAccess,
  createDefaultNotificationPreferences,
  type NotificationPreferences,
  type UpdateNotificationPreferences,
  type NotificationPreferenceActor,
  type NotificationPreferenceAction,
} from "../contracts/notification-preferences.js";

export interface NotificationPreferenceRepository {
  findByResidentId(
    residentId: string,
  ): Promise<NotificationPreferences | null>;

  create(
    preferences: NotificationPreferences,
  ): Promise<void>;

  update(
    preferenceId: string,
    expectedVersion: number,
    preferences: NotificationPreferences,
  ): Promise<boolean>;

  transaction<T>(
    operation: (
      repository: NotificationPreferenceRepository,
    ) => Promise<T>,
  ): Promise<T>;
}

export interface NotificationPreferenceAuditWriter {
  append(input: {
    eventId: string;
    preferenceId: string;
    residentId: string;
    actorId: string;
    actorRole: NotificationPreferenceActor["role"];
    eventType:
      | "PREFERENCES_CREATED"
      | "PREFERENCES_UPDATED";
    occurredAt: string;
    details: Record<string, unknown>;
  }): Promise<void>;
}

export interface NotificationPreferenceDependencies {
  repository: NotificationPreferenceRepository;
  audit: NotificationPreferenceAuditWriter;
  createId?: () => string;
  now?: () => Date;
  defaultTimeZone?: string;
}

export class NotificationPreferenceError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "VERSION_CONFLICT"
      | "VALIDATION_ERROR"
      | "ALREADY_EXISTS",
  ) {
    super(message);
    this.name = "NotificationPreferenceError";
  }
}

export class NotificationPreferenceService {
  private readonly repository: NotificationPreferenceRepository;
  private readonly audit: NotificationPreferenceAuditWriter;
  private readonly createId: () => string;
  private readonly now: () => Date;
  private readonly defaultTimeZone: string;

  constructor(dependencies: NotificationPreferenceDependencies) {
    this.repository = dependencies.repository;
    this.audit = dependencies.audit;
    this.createId =
      dependencies.createId ?? (() => crypto.randomUUID());
    this.now = dependencies.now ?? (() => new Date());
    this.defaultTimeZone =
      dependencies.defaultTimeZone ?? "America/Indiana/Indianapolis";

    try {
      new Intl.DateTimeFormat("en-US", {
        timeZone: this.defaultTimeZone,
      });
    } catch {
      throw new Error("defaultTimeZone must be a valid IANA time zone.");
    }
  }

  async getOrCreate(
    residentId: string,
    actorInput: NotificationPreferenceActor,
  ): Promise<NotificationPreferences> {
    const actor = this.parseActor(actorInput);
    this.assertAccess(actor, "VIEW", residentId);

    const existing = await this.repository.findByResidentId(residentId);

    if (existing) {
      return NotificationPreferencesSchema.parse(existing);
    }

    if (
      actor.role !== "resident" &&
      actor.role !== "authorized_representative" &&
      actor.role !== "system"
    ) {
      throw new NotificationPreferenceError(
        "This actor cannot initialize resident preferences.",
        "FORBIDDEN",
      );
    }

    const now = this.now().toISOString();

    const preferences = createDefaultNotificationPreferences({
      preferenceId: this.createId(),
      residentId,
      now,
      timeZone: this.defaultTimeZone,
    });

    await this.repository.transaction(async (repository) => {
      const concurrent = await repository.findByResidentId(residentId);

      if (concurrent) {
        throw new NotificationPreferenceError(
          "Preferences were created by another request.",
          "ALREADY_EXISTS",
        );
      }

      await repository.create(preferences);

      await this.audit.append({
        eventId: this.createId(),
        preferenceId: preferences.preferenceId,
        residentId,
        actorId: actor.actorId,
        actorRole: actor.role,
        eventType: "PREFERENCES_CREATED",
        occurredAt: now,
        details: {
          language: preferences.language,
          preferredChannels: preferences.preferredChannels,
        },
      });
    });

    return preferences;
  }

  async get(
    residentId: string,
    actorInput: NotificationPreferenceActor,
  ): Promise<NotificationPreferences> {
    const actor = this.parseActor(actorInput);
    this.assertAccess(actor, "VIEW", residentId);

    const preferences =
      await this.repository.findByResidentId(residentId);

    if (!preferences) {
      throw new NotificationPreferenceError(
        "Notification preferences were not found.",
        "NOT_FOUND",
      );
    }

    return NotificationPreferencesSchema.parse(preferences);
  }

  async update(
    residentId: string,
    actorInput: NotificationPreferenceActor,
    requestInput: UpdateNotificationPreferences,
  ): Promise<NotificationPreferences> {
    const actor = this.parseActor(actorInput);
    this.assertAccess(actor, "UPDATE", residentId);

    const request =
      UpdateNotificationPreferencesSchema.parse(requestInput);

    return this.repository.transaction(async (repository) => {
      const current = await repository.findByResidentId(residentId);

      if (!current) {
        throw new NotificationPreferenceError(
          "Notification preferences were not found.",
          "NOT_FOUND",
        );
      }

      const validatedCurrent =
        NotificationPreferencesSchema.parse(current);

      if (validatedCurrent.version !== request.expectedVersion) {
        throw new NotificationPreferenceError(
          "Preferences have changed. Reload them before updating.",
          "VERSION_CONFLICT",
        );
      }

      const {
        expectedVersion: _expectedVersion,
        ...changes
      } = request;

      const updated = NotificationPreferencesSchema.parse({
        ...validatedCurrent,
        ...changes,
        updatedAt: this.now().toISOString(),
        version: validatedCurrent.version + 1,
      });

      const saved = await repository.update(
        validatedCurrent.preferenceId,
        validatedCurrent.version,
        updated,
      );

      if (!saved) {
        throw new NotificationPreferenceError(
          "Preferences were updated by another request.",
          "VERSION_CONFLICT",
        );
      }

      await this.audit.append({
        eventId: this.createId(),
        preferenceId: updated.preferenceId,
        residentId,
        actorId: actor.actorId,
        actorRole: actor.role,
        eventType: "PREFERENCES_UPDATED",
        occurredAt: updated.updatedAt,
        details: {
          changedFields: Object.keys(changes),
          version: updated.version,
        },
      });

      return updated;
    });
  }

  private parseActor(
    actorInput: NotificationPreferenceActor,
  ): NotificationPreferenceActor {
    return NotificationPreferenceActorSchema.parse(actorInput);
  }

  private assertAccess(
    actor: NotificationPreferenceActor,
    action: NotificationPreferenceAction,
    residentId: string,
  ): void {
    if (
      !evaluateNotificationPreferenceAccess(
        actor,
        action,
        residentId,
      )
    ) {
      throw new NotificationPreferenceError(
        "The actor is not authorized to access these preferences.",
        "FORBIDDEN",
      );
    }
  }
}
