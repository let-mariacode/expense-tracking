import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { SUPPORTED_CURRENCIES } from "../../shared/money/currencies.js";
import { errorResponseSchema } from "../../shared/errors/error-response.js";
import { ratesQuerySchema, ratesResponseSchema } from "./rates.schemas.js";
import { PIVOT_CURRENCY } from "./rates.types.js";
import type { RatesService } from "./rates.service.js";

export const ratesRoutes: FastifyPluginAsyncZod<{ ratesService: RatesService }> = async (
  app,
  { ratesService },
) => {
  app.addHook("onRequest", app.authenticate);

  app.get(
    "/currencies/rates",
    {
      schema: {
        tags: ["currencies"],
        security: [{ bearerAuth: [] }],
        summary: "Exchange rates against UAH",
        description:
          "Every rate is UAH per 1 unit of the currency. With `date`: the official NBU rates " +
          "of that day, stored permanently. Without: current rates (Monobank, cached 15 minutes, " +
          "falling back to the NBU, then to the last known rate marked `stale`). " +
          "A rate that cannot be had is listed under `unavailable`, never replaced by another day's rate.",
        querystring: ratesQuerySchema,
        response: { 200: ratesResponseSchema, 400: errorResponseSchema, 401: errorResponseSchema },
      },
    },
    async (request) => {
      const { date, currencies } = request.query;

      if (date) {
        const wanted = (currencies ?? SUPPORTED_CURRENCIES).filter(
          (code) => code !== PIVOT_CURRENCY,
        );

        const results = await ratesService.getHistorical(date, wanted);
        const rates = [];
        const unavailable = [];

        for (const [currency, result] of results) {
          if (result.ok) {
            rates.push({
              currency,
              rate: result.value.rate,
              provider: result.value.provider,
              effective_at: result.value.effectiveDate,
              fetched_at: null,
              stale: false,
            });
          } else if (currencies) {
            unavailable.push({ currency, reason: result.reason });
          }
        }

        return {
          base: "UAH" as const,
          unit: "UAH per 1 unit of the currency" as const,
          mode: "historical" as const,
          date,
          rates,
          unavailable,
        };
      }

      const live = currencies
        ? await ratesService.getLive(currencies)
        : await ratesService.getAllLive();

      return {
        base: "UAH" as const,
        unit: "UAH per 1 unit of the currency" as const,
        mode: "current" as const,
        date: null,
        rates: live.rates.map((rate) => ({
          currency: rate.currency,
          rate: rate.rate,
          provider: rate.provider,
          effective_at: rate.effectiveAt,
          fetched_at: rate.fetchedAt,
          stale: rate.stale,
        })),
        // Without an explicit list, "everything the source quotes" is not an error for the rest.
        unavailable: currencies ? live.unavailable : [],
      };
    },
  );
};
