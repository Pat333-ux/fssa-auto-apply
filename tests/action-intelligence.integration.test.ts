import { describe, expect, it, vi } from "vitest";
import { ActionEventProcessor, type OutboxRecord } from "../src/services/action-event-processor.js";

describe("Phase 7 action intelligence integration", () => {
  it("suppresses duplicate outbox replays using the same idempotency key", async () => {
    const seenDigests = new Set<string>();

    const mockDb = {
      processedOutboxEvent: {
        findUnique: vi.fn(async ({ where }: { where: { keyDigest: string } }) =>
          seenDigests.has(where.keyDigest) ? { id: "existing-id" } : null,
        ),
        create: vi.fn(async ({ data }: { data: { keyDigest: string } }) => {
          seenDigests.add(data.keyDigest);
          return { id: "new-id" };
        }),
      },
    };

    const mockEngine = {
      ingestDeadlineEvent: vi.fn(async () => undefined),
    };

    const processor = new ActionEventProcessor(
      mockDb as never,
      mockEngine as never,
      "test-hmac-secret-key",
    );

    const record: OutboxRecord = {
      id: "outbox-1",
      idempotencyKey: "snap:res-1:obl-1:72H_REMINDER",
      residentId: "11111111-1111-4111-8111-111111111111",
      obligationId: "22222222-2222-4222-8222-222222222222",
      program: "SNAP",
      kind: "72H_REMINDER",
      dueAtIso: "2026-12-25T17:00:00.000Z",
    };

    const first = await processor.processOutboxRecord(record);
    const second = await processor.processOutboxRecord(record);

    expect(first.status).toBe("processed");
    expect(second.status).toBe("duplicate");
    expect(mockEngine.ingestDeadlineEvent).toHaveBeenCalledTimes(1);
  });
});
