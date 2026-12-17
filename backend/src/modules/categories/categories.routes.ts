import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { errorResponseSchema } from "../../shared/errors/error-response.js";

import {
  categoryResponseSchema,
  createCategoryBodySchema,
  toCategoryResponse,
  updateCategoryBodySchema,
} from "./categories.schemas.js";
import type { CategoriesService } from "./categories.service.js";

export const categoriesRoutes: FastifyPluginAsyncZod<{
  categoriesService: CategoriesService;
}> = async (app, { categoriesService }) => {
  app.addHook("onRequest", app.authenticate);

  const common = { tags: ["categories"], security: [{ bearerAuth: [] }] };

  const errors = {
    400: errorResponseSchema,
    401: errorResponseSchema,
    403: errorResponseSchema,
    404: errorResponseSchema,
    409: errorResponseSchema,
  };

  const params = z.object({ id: z.uuid() });

  app.get(
    "/categories",
    {
      schema: {
        ...common,
        summary: "List system and own categories",
        response: {
          200: z.object({ categories: z.array(categoryResponseSchema) }),
          401: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const categories = await categoriesService.list(request.userId);

      return { categories: categories.map(toCategoryResponse) };
    },
  );

  app.post(
    "/categories",
    {
      schema: {
        ...common,
        summary: "Create a category",
        body: createCategoryBodySchema,
        response: { 201: categoryResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const category = await categoriesService.create(request.userId, request.body);

      return reply.status(201).send(toCategoryResponse(category));
    },
  );

  app.patch(
    "/categories/:id",
    {
      schema: {
        ...common,
        summary: "Rename an own category",
        params,
        body: updateCategoryBodySchema,
        response: { 200: categoryResponseSchema, ...errors },
      },
    },
    async (request) =>
      toCategoryResponse(
        await categoriesService.rename(request.userId, request.params.id, request.body.name),
      ),
  );

  app.delete(
    "/categories/:id",
    {
      schema: {
        ...common,
        summary: "Delete an own category; its transactions become uncategorized",
        params,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      await categoriesService.delete(request.userId, request.params.id);

      return reply.status(204).send(null);
    },
  );
};
