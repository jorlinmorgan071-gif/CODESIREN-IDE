// server/tests/unit/error-handler.test.ts
// Phase 1, Item 2 (Robust / No Crash) — verification that the global error
// middleware returns structured E_* codes (acceptance criterion: "Server has
// global error middleware returning structured error codes (E_*) on all
// routes"). The logging dependencies are mocked so the test is isolated.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/observability/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
  captureError: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/monitoring/security-log.js', () => ({
  logSecurityEvent: vi.fn(),
}));

import { errorHandler, notFoundHandler } from '../../src/middleware/error-handler.js';
import type { Request, Response, NextFunction } from 'express';

function mockRes(): Response {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    headersSent: false,
    on: vi.fn(),
    once: vi.fn(),
    emit: vi.fn(),
    end: vi.fn(),
  };
  return res as unknown as Response;
}

function mockReq(path = '/api/test', method = 'GET'): Request {
  return { path, method, ip: '127.0.0.1', originalUrl: path } as unknown as Request;
}

describe('error-handler middleware (Phase 1, Item 2 — structured E_* codes)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('errorHandler returns HTTP 500 with code E_INTERNAL on an uncaught error', () => {
    const req = mockReq('/api/widgets', 'POST');
    const res = mockRes();
    const err = new Error('something went wrong');

    errorHandler(err, req, res, vi.fn() as unknown as NextFunction);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'E_INTERNAL', error: 'Internal server error' }),
    );
  });

  it('errorHandler does not leak the error message in production', () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const res = mockRes();
      errorHandler(new Error('secret internals'), mockReq(), res, vi.fn() as unknown as NextFunction);
      const jsonMock = res.json as unknown as ReturnType<typeof vi.fn>;
      const payload = jsonMock.mock.calls[0][0] as {
        message?: string;
        stack?: string;
      };
      expect(payload.message).toBeUndefined();
      expect(payload.stack).toBeUndefined();
    } finally {
      process.env.NODE_ENV = prev;
    }
  });

  it('notFoundHandler returns HTTP 404 with code E_NOT_FOUND and the path', () => {
    const req = mockReq('/api/no-such-route', 'GET');
    const res = mockRes();

    notFoundHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'E_NOT_FOUND', path: '/api/no-such-route' }),
    );
  });
});
