// Known router definitions. The launcher manages these as containerized backends.

export interface RouterPort {
  name: string;
  containerPort: number;
  defaultHostPort: number;
}

export interface RouterVolume {
  name: string;
  containerPath: string;
}

export interface RouterDefinition {
  id: string;
  label: string;
  imageRepo: string;
  releaseRepo: string;
  defaultTag: string;
  ports: RouterPort[];
  volumes: RouterVolume[];
  defaultEnv: Record<string, string>;
  generatedEnvKeys: string[];
  needsRedis?: boolean;
  redisImage?: string;
  healthPath: string;
}

export const ROUTERS: Record<string, RouterDefinition> = {
  "9router": {
    id: "9router",
    label: "9router",
    imageRepo: "decolua/9router",
    releaseRepo: "decolua/9router",
    defaultTag: "latest",
    ports: [
      { name: "dashboard", containerPort: 20128, defaultHostPort: 20128 },
    ],
    volumes: [{ name: "data", containerPath: "/app/data" }],
    defaultEnv: {
      PORT: "20128",
      HOSTNAME: "0.0.0.0",
      DATA_DIR: "/app/data",
    },
    generatedEnvKeys: ["INITIAL_PASSWORD", "JWT_SECRET", "API_KEY_SECRET", "MACHINE_ID_SALT"],
    healthPath: "/api/health",
  },
  omniroute: {
    id: "omniroute",
    label: "OmniRoute",
    imageRepo: "diegosouzapw/omniroute",
    releaseRepo: "diegosouzapw/OmniRoute",
    defaultTag: "latest",
    ports: [
      { name: "dashboard", containerPort: 20128, defaultHostPort: 20128 },
      { name: "api", containerPort: 20129, defaultHostPort: 20129 },
      { name: "live_ws", containerPort: 20132, defaultHostPort: 20132 },
    ],
    volumes: [{ name: "data", containerPath: "/app/data" }],
    defaultEnv: {
      DATA_DIR: "/app/data",
      PORT: "20128",
      DASHBOARD_PORT: "20128",
      API_PORT: "20129",
      API_HOST: "0.0.0.0",
      LIVE_WS_PORT: "20132",
      LIVE_WS_HOST: "0.0.0.0",
      LIVE_WS_ALLOWED_ORIGINS: "http://localhost:20128,http://127.0.0.1:20128",
      REDIS_URL: "redis://omniroute-redis:6379",
      NODE_OPTIONS: "--max-old-space-size=2048",
    },
    generatedEnvKeys: [],
    needsRedis: true,
    redisImage: "redis:8.6.5-alpine",
    healthPath: "/v1/models",
  },
};

export const CUSTOM_ROUTER_ID = "custom";

export function getRouter(id: string): RouterDefinition | null {
  return ROUTERS[id] ?? null;
}
