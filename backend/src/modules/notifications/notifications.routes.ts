import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { NOTIFICATION_KINDS } from "../../infrastructure/database/schema/index.js";
import { notFound } from "../../shared/errors/app-error.js";
import { errorResponseSchema } from "../../shared/errors/error-response.js";

import type { createNotificationsRepository } from "./notifications.repository.js";

const notificationSchema = z.object({
  id: z.uuid(),
  kind: z.enum(NOTIFICATION_KINDS),
  params: z.record(z.string(), z.union([z.string(), z.number()])),
  created_at: z.iso.datetime(),
  read: z.boolean(),
});

export const notificationsRoutes: FastifyPluginAsyncZod<{
  repository: ReturnType<typeof createNotificationsRepository>;
}> = async (app, { repository }) => {
  app.addHook("onRequest", app.authenticate);

  const common = { tags: ["notifications"], security: [{ bearerAuth: [] }] };

  app.get(
    "/notifications",
    {
      schema: {
        ...common,
        summary: "The latest notifications, newest first",
        response: {
          200: z.object({ notifications: z.array(notificationSchema) }),
          401: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const rows = await repository.list(request.userId);

      return {
        notifications: rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          params: row.params,
          created_at: row.createdAt.toISOString(),
          read: row.readAt !== null,
        })),
      };
    },
  );

  app.post(
    "/notifications/read-all",
    {
      schema: {
        ...common,
        summary: "Mark every notification as read",
        response: { 204: z.null(), 401: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await repository.markAllRead(request.userId);

      return reply.status(204).send(null);
    },
  );

  app.post(
    "/notifications/:id/read",
    {
      schema: {
        ...common,
        summary: "Mark one notification as read",
        params: z.object({ id: z.uuid() }),
        response: { 204: z.null(), 401: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const found = await repository.markRead(request.userId, request.params.id);

      if (!found) throw notFound("notification_not_found", "Notification not found");

      return reply.status(204).send(null);
    },
  );
};
