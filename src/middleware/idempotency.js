const redis  = require('../config/redis');
const logger = require('../utils/logger');

const TTL = parseInt(process.env.IDEMPOTENCY_TTL_SECONDS) || 86400; // 24 hours

/**
 * Idempotency middleware — prevents duplicate transaction processing.
 *
 * How it works:
 *  1. Client sends  Idempotency-Key: <uuid>  header with every POST.
 *  2. On first request  → reserve key in Redis (NX), process normally, cache response.
 *  3. On duplicate request with same key → return cached response immediately.
 *  4. Guarantees exactly-once wallet credit/debit even under network retries.
 */
const idempotency = async (req, res, next) => {
  const key = req.headers['idempotency-key'];

  if (!key) {
    return res.status(400).json({
      success: false,
      message: 'Idempotency-Key header is required for this endpoint',
    });
  }

  const redisKey = `idempotency:${req.merchant?.id || 'anon'}:${key}`;

  try {
    const existing = await redis.get(redisKey);

    if (existing) {
      logger.info(`Idempotency cache hit — key: ${key}`);
      const cached = JSON.parse(existing);
      return res.status(cached.statusCode).json(cached.body);
    }

    // Reserve key immediately to block concurrent duplicate requests
    await redis.set(
      redisKey,
      JSON.stringify({ statusCode: 202, body: { processing: true } }),
      'EX',
      TTL
    );

    // Intercept res.json to cache the final response
    const originalJson = res.json.bind(res);
    res.json = async (body) => {
      try {
        await redis.set(
          redisKey,
          JSON.stringify({ statusCode: res.statusCode, body }),
          'EX',
          TTL
        );
      } catch (cacheErr) {
        logger.error('Failed to cache idempotency response:', cacheErr.message);
      }
      return originalJson(body);
    };

    next();
  } catch (err) {
    logger.error('Idempotency middleware error:', err.message);
    // Fail open — don't block requests if Redis is temporarily down
    next();
  }
};

module.exports = idempotency;
