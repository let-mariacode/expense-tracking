import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { errorResponseSchema } from "../../shared/errors/error-response.js";
import { toUserResponse, updateMeBodySchema, userResponseSchema } from "./users.schemas.js";
import type { UsersService } from "./users.service.js";

export const usersRoutes: FastifyPluginAsyncZod<{ usersService: UsersService }> = async (
  app,
  { usersService },
) => {
  app.addHook("onRequest", app.authenticate);

  app.get(
    "/users/me",
    {
      schema: {
        tags: ["users"],
        summary: "Get the current user profile",
        security: [{ bearerAuth: [] }],
        response: { 200: userResponseSchema, 401: errorResponseSchema },
      },
    },
    async (request) => toUserResponse(await usersService.getProfile(request.userId)),
  );

  app.patch(
    "/users/me",
    {
      schema: {
        tags: ["users"],
        summary: "Update the current user profile",
        security: [{ bearerAuth: [] }],
        body: updateMeBodySchema,
        response: { 200: userResponseSchema, 400: errorResponseSchema, 401: errorResponseSchema },
      },
    },
    async (request) =>
      toUserResponse(
        await usersService.updateProfile(request.userId, {
          ...(request.body.base_currency === undefined
            ? {}
            : { baseCurrency: request.body.base_currency }),
          ...(request.body.timezone === undefined ? {} : { timezone: request.body.timezone }),
        }),
      ),
  );
};
