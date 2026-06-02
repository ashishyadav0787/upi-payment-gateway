cd "/Users/ashish/Desktop/Fintech Backend Sysyem/upi-payment-gateway"process.env.NODE_ENV   = 'test';
process.env.PORT       = '3001';
process.env.MONGO_URI  = 'mongodb://localhost:27017/upi_gateway_test';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';
process.env.JWT_SECRET = 'test_secret_key';
process.env.UPI_HANDLE = 'bharatpe';

const request = require('supertest');
const app     = require('../src/app');

describe('Health Check', () => {
  it('GET /health → 200 UP', async () => {
    const res = await request(app).get('/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('UP');
  });
});

describe('Merchant Registration Validation', () => {
  it('should reject missing fields → 400', async () => {
    const res = await request(app)
      .post('/api/merchants/register')
      .send({ email: 'bad@example.com' });
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });
});

describe('Auth Guard', () => {
  it('GET /api/merchants/profile without token → 401', async () => {
    const res = await request(app).get('/api/merchants/profile');
    expect(res.statusCode).toBe(401);
  });

  it('POST /api/transactions/transfer without token → 401', async () => {
    const res = await request(app)
      .post('/api/transactions/transfer')
      .send({ receiverUpiId: 'test@bharatpe', amount: 100 });
    expect(res.statusCode).toBe(401);
  });
});

describe('404 Handler', () => {
  it('unknown route → 404', async () => {
    const res = await request(app).get('/api/nonexistent');
    expect(res.statusCode).toBe(404);
  });
});
