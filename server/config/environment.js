/**
 * TRUFOCUS STUDIO ERP — PHASE 5 PRODUCTION ENVIRONMENT CONFIGURATION
 * Module: server/config/environment.js
 * 
 * Enforces strict environment separation across development, staging, and production.
 * Validates required configuration variables and prevents insecure defaults in production.
 */

export const ENVIRONMENTS = {
  DEVELOPMENT: 'development',
  STAGING: 'staging',
  PRODUCTION: 'production',
  TEST: 'test'
};

export class EnvironmentConfigError extends Error {
  constructor(message, missingVars = []) {
    super(`[ENV_CONFIG_ERROR] ${message} (Missing/Invalid: ${missingVars.join(', ')})`);
    this.name = 'EnvironmentConfigError';
    this.missingVars = missingVars;
  }
}

export function validateEnvironment(env = process.env) {
  const currentEnv = env.NODE_ENV || ENVIRONMENTS.DEVELOPMENT;
  const isProduction = currentEnv === ENVIRONMENTS.PRODUCTION;
  const isStaging = currentEnv === ENVIRONMENTS.STAGING;

  const requiredInProduction = [
    'DATABASE_URL',
    'JWT_SECRET',
    'JWT_REFRESH_SECRET',
    'COOKIE_SECRET',
    'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET_NAME',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET'
  ];

  const missing = [];

  if (isProduction) {
    for (const v of requiredInProduction) {
      if (!env[v] || env[v].trim() === '') {
        missing.push(v);
      }
    }

    // Check that secrets are not using placeholder or test defaults
    const weakSecrets = ['secret', 'changeme', 'password', 'test', 'demo', 'default'];
    if (env.JWT_SECRET && weakSecrets.includes(env.JWT_SECRET.toLowerCase())) {
      throw new EnvironmentConfigError('JWT_SECRET cannot use insecure default in production', ['JWT_SECRET']);
    }

    if (missing.length > 0) {
      throw new EnvironmentConfigError('Production environment missing mandatory configurations', missing);
    }
  }

  return {
    environment: currentEnv,
    isProduction,
    isStaging,
    isDevelopment: currentEnv === ENVIRONMENTS.DEVELOPMENT,
    isTest: currentEnv === ENVIRONMENTS.TEST,
    databaseEnv: env.DATABASE_ENV || currentEnv,
    ports: {
      http: parseInt(env.PORT || '3000', 10),
      metrics: parseInt(env.METRICS_PORT || '9090', 10)
    },
    r2Prefix: `tenants/`,
    redisKeyPrefix: env.REDIS_KEY_PREFIX || `trufocus:${currentEnv}:`
  };
}

export default validateEnvironment;
