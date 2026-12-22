
export type AuthenticationRole =
  | "RESIDENT"
  | "CASEWORKER"
  | "OPERATOR"
  | "ADMINISTRATOR"
  | "SYSTEM";

export interface AuthenticatedPrincipal {
  subject: string;
  roles: AuthenticationRole[];
  issuer: string;
  audience: string;
  expiresAt: number;
}

export interface TokenVerificationResult {
  valid: boolean;
  principal?: AuthenticatedPrincipal;
  error?: string;
}

export interface TokenVerifier {
  verify(token: string): Promise<TokenVerificationResult>;
}

export interface AuthenticationRequest {
  headers: Record<string, string | string[] | undefined>;
}

export interface AuthenticationSuccess {
  authenticated: true;
  principal: AuthenticatedPrincipal;
}

export interface AuthenticationFailure {
  authenticated: false;
  statusCode: 401;
  error: string;
}

export type AuthenticationResult =
  | AuthenticationSuccess
  | AuthenticationFailure;

export interface AuthenticationConfig {
  expectedIssuer: string;
  expectedAudience: string;
  allowedRoles: AuthenticationRole[];
  clockToleranceSeconds?: number;
}

export class AuthenticationMiddleware {
  private readonly verifier: TokenVerifier;
  private readonly config: AuthenticationConfig;

  constructor(
    verifier: TokenVerifier,
    config: AuthenticationConfig
  ) {
    if (!verifier || typeof verifier.verify !== "function") {
      throw new Error("A valid token verifier is required");
    }

    if (!config.expectedIssuer.trim()) {
      throw new Error("Expected token issuer is required");
    }

    if (!config.expectedAudience.trim()) {
      throw new Error("Expected token audience is required");
    }

    if (!Array.isArray(config.allowedRoles)) {
      throw new Error("Allowed roles must be configured");
    }

    const tolerance = config.clockToleranceSeconds ?? 30;

    if (!Number.isFinite(tolerance) || tolerance < 0) {
      throw new Error("Clock tolerance must be non-negative");
    }

    this.verifier = verifier;
    this.config = {
      ...config,
      allowedRoles: [...config.allowedRoles],
      clockToleranceSeconds: tolerance
    };
  }

  async authenticate(
    request: AuthenticationRequest,
    now: Date = new Date()
  ): Promise<AuthenticationResult> {
    if (!request || !request.headers) {
      return this.reject("Request headers are required");
    }

    const authorization = this.getAuthorizationHeader(
      request.headers
    );

    if (!authorization) {
      return this.reject("Authorization header is required");
    }

    const match = authorization.match(/^Bearer\s+(\S+)$/i);

    if (!match) {
      return this.reject("Bearer token format is invalid");
    }

    const token = match[1];

    try {
      const verification = await this.verifier.verify(token);

      if (!verification.valid || !verification.principal) {
        return this.reject("Bearer token is invalid");
      }

      const principal = verification.principal;

      if (
        typeof principal.subject !== "string" ||
        !principal.subject.trim()
      ) {
        return this.reject("Authenticated subject is missing");
      }

      if (
        principal.issuer !== this.config.expectedIssuer
      ) {
        return this.reject("Token issuer is not trusted");
      }

      if (
        principal.audience !== this.config.expectedAudience
      ) {
        return this.reject("Token audience is not authorized");
      }

      if (!Array.isArray(principal.roles)) {
        return this.reject("Token roles are invalid");
      }

      if (
        !Number.isFinite(principal.expiresAt) ||
        principal.expiresAt <= 0
      ) {
        return this.reject("Token expiration is invalid");
      }

      const currentTime = Math.floor(now.getTime() / 1000);
      const tolerance = this.config.clockToleranceSeconds ?? 30;

      if (
        principal.expiresAt + tolerance <= currentTime
      ) {
        return this.reject("Bearer token has expired");
      }

      const validRoles = new Set<AuthenticationRole>([
        "RESIDENT",
        "CASEWORKER",
        "OPERATOR",
        "ADMINISTRATOR",
        "SYSTEM"
      ]);

      if (
        principal.roles.some((role) => !validRoles.has(role))
      ) {
        return this.reject("Token contains an unsupported role");
      }

      if (
        !principal.roles.some((role) =>
          this.config.allowedRoles.includes(role)
        )
      ) {
        return this.reject("Token does not have an allowed role");
      }

      return {
        authenticated: true,
        principal: {
          ...principal,
          roles: [...principal.roles]
        }
      };
    } catch {
      return this.reject("Token verification failed");
    }
  }

  private getAuthorizationHeader(
    headers: AuthenticationRequest["headers"]
  ): string | undefined {
    const key = Object.keys(headers).find(
      (header) => header.toLowerCase() === "authorization"
    );

    if (!key) {
      return undefined;
    }

    const value = headers[key];

    if (typeof value !== "string") {
      return undefined;
    }

    return value.trim();
  }

  private reject(error: string): AuthenticationFailure {
    return {
      authenticated: false,
      statusCode: 401,
      error
    };
  }
}
