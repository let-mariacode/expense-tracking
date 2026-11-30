import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { getMinorUnits, SUPPORTED_CURRENCIES } from "../../shared/money/currencies.js";

export const currenciesResponseSchema = z.object({
  currencies: z.array(
    z.object({
      code: z.string().describe("ISO 4217 code"),
      minor_units: z.number().int().describe("Digits after the decimal point (0 or 2)"),
    }),
  ),
});

const body = {
  currencies: SUPPORTED_CURRENCIES.map((code) => ({ code, minor_units: getMinorUnits(code) })),
};

/**
 * Public, static list of the currencies the API accepts, so clients (the
 * registration form) do not keep their own copy. Not in the original
 * endpoint list; see docs/phase-0-foundations.md.
 */
export const currenciesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/currencies",
    {
      schema: {
        tags: ["currencies"],
        summary: "List supported currencies",
        response: { 200: currenciesResponseSchema },
      },
    },
    async (_request, reply) => {
      // The list only changes with a deploy.
      void reply.header("cache-control", "public, max-age=3600");

      return body;
    },
  );
};
