/**
 * Trust exactly one reverse proxy: the peer that opened the connection, and nothing before it.
 * A function, because Fastify trusts nobody when it is given a number of hops.
 */
export const trustOneProxy = (_address: string, hop: number): boolean => hop === 0;
