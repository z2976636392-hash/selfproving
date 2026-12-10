import type { AiConfig, AiEndpointProfile, ReasoningEffort } from '../types/models';
import { createId } from './stats';

export function deriveEndpointName(baseUrl: string, fallbackIndex = 1): string {
  const trimmed = baseUrl.trim();
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname) {
        return parsed.hostname.replace(/^www\./, '');
      }
    } catch {
      // Fall back to default label
    }
  }
  return `接口端口 ${fallbackIndex}`;
}

export function getAiEndpointState(aiConfig: AiConfig): {
  endpoints: AiEndpointProfile[];
  activeEndpoint: AiEndpointProfile | null;
  activeEndpointId: string;
} {
  const existing = Array.isArray(aiConfig.endpoints) ? aiConfig.endpoints : [];
  if (existing.length > 0) {
    const matched =
      existing.find((ep) => ep.id === aiConfig.activeEndpointId) ?? existing[0];
    return {
      endpoints: existing,
      activeEndpoint: matched,
      activeEndpointId: matched.id,
    };
  }

  // Smoothly migrate legacy single-endpoint configuration without losing user's key or models
  const hasLegacyData = Boolean(
    aiConfig.baseUrl.trim() || aiConfig.apiKey.trim() || aiConfig.model.trim(),
  );
  if (hasLegacyData) {
    const migrated: AiEndpointProfile = {
      id: aiConfig.activeEndpointId || 'ep-default',
      name: deriveEndpointName(aiConfig.baseUrl, 1),
      baseUrl: aiConfig.baseUrl.trim(),
      apiKey: aiConfig.apiKey.trim(),
      model: aiConfig.model.trim(),
      availableModels: aiConfig.availableModels ?? [],
      favoriteModels: aiConfig.favoriteModels ?? [],
      reasoningEffort: aiConfig.reasoningEffort ?? 'auto',
      temperature: aiConfig.temperature,
    };
    return {
      endpoints: [migrated],
      activeEndpoint: migrated,
      activeEndpointId: migrated.id,
    };
  }

  return {
    endpoints: [],
    activeEndpoint: null,
    activeEndpointId: '',
  };
}

export function syncAiConfigFromEndpoints(
  baseConfig: AiConfig,
  endpoints: AiEndpointProfile[],
  activeEndpointId: string,
): AiConfig {
  if (endpoints.length === 0) {
    return {
      ...baseConfig,
      baseUrl: '',
      apiKey: '',
      model: '',
      availableModels: [],
      favoriteModels: [],
      reasoningEffort: baseConfig.reasoningEffort ?? 'auto',
      endpoints: [],
      activeEndpointId: '',
    };
  }

  const active =
    endpoints.find((ep) => ep.id === activeEndpointId) ?? endpoints[0];

  return {
    ...baseConfig,
    baseUrl: active.baseUrl,
    apiKey: active.apiKey,
    model: active.model,
    temperature: active.temperature ?? baseConfig.temperature,
    availableModels: active.availableModels ?? [],
    favoriteModels: active.favoriteModels ?? [],
    reasoningEffort: active.reasoningEffort ?? baseConfig.reasoningEffort ?? 'auto',
    endpoints,
    activeEndpointId: active.id,
  };
}

export function upsertAiEndpoint(
  aiConfig: AiConfig,
  input: {
    id?: string;
    name?: string;
    baseUrl: string;
    apiKey: string;
    model: string;
    availableModels?: string[];
    favoriteModels?: string[];
    reasoningEffort?: ReasoningEffort;
    temperature?: number;
  },
  options: { activate?: boolean; includeProgressContext?: boolean } = {},
): { nextConfig: AiConfig; savedId: string } {
  const { endpoints, activeEndpointId } = getAiEndpointState(aiConfig);
  const activate = options.activate ?? true;
  const trimmedUrl = input.baseUrl.trim();
  const trimmedKey = input.apiKey.trim();
  const trimmedModel = input.model.trim();

  const existingIndex = input.id
    ? endpoints.findIndex((ep) => ep.id === input.id)
    : -1;

  const savedId =
    existingIndex >= 0 ? endpoints[existingIndex].id : input.id || createId('ep');
  const nextIndex = existingIndex >= 0 ? existingIndex + 1 : endpoints.length + 1;
  const resolvedName =
    input.name?.trim() || deriveEndpointName(trimmedUrl, nextIndex);

  const profile: AiEndpointProfile = {
    id: savedId,
    name: resolvedName,
    baseUrl: trimmedUrl,
    apiKey: trimmedKey,
    model: trimmedModel,
    availableModels:
      input.availableModels ??
      (existingIndex >= 0 ? endpoints[existingIndex].availableModels : []),
    favoriteModels:
      input.favoriteModels ??
      (existingIndex >= 0 ? endpoints[existingIndex].favoriteModels : []),
    reasoningEffort:
      input.reasoningEffort ??
      (existingIndex >= 0
        ? endpoints[existingIndex].reasoningEffort
        : aiConfig.reasoningEffort ?? 'auto'),
    temperature:
      input.temperature ??
      (existingIndex >= 0 ? endpoints[existingIndex].temperature : aiConfig.temperature),
  };

  const nextEndpoints =
    existingIndex >= 0
      ? endpoints.map((ep, idx) => (idx === existingIndex ? profile : ep))
      : [...endpoints, profile];

  const nextActiveId = activate
    ? savedId
    : activeEndpointId || savedId;

  const baseWithContext: AiConfig = {
    ...aiConfig,
    includeProgressContext:
      options.includeProgressContext ?? aiConfig.includeProgressContext,
  };

  return {
    nextConfig: syncAiConfigFromEndpoints(baseWithContext, nextEndpoints, nextActiveId),
    savedId,
  };
}

export function switchActiveAiEndpoint(
  aiConfig: AiConfig,
  endpointId: string,
): AiConfig {
  const { endpoints } = getAiEndpointState(aiConfig);
  if (!endpoints.some((ep) => ep.id === endpointId)) {
    return aiConfig;
  }
  return syncAiConfigFromEndpoints(aiConfig, endpoints, endpointId);
}

export function deleteAiEndpoint(
  aiConfig: AiConfig,
  endpointId: string,
): AiConfig {
  const { endpoints, activeEndpointId } = getAiEndpointState(aiConfig);
  const nextEndpoints = endpoints.filter((ep) => ep.id !== endpointId);
  const nextActiveId =
    activeEndpointId === endpointId
      ? (nextEndpoints[0]?.id ?? '')
      : activeEndpointId;
  return syncAiConfigFromEndpoints(aiConfig, nextEndpoints, nextActiveId);
}

export function patchActiveAiEndpoint(
  aiConfig: AiConfig,
  patch: Partial<
    Pick<
      AiEndpointProfile,
      'model' | 'availableModels' | 'favoriteModels' | 'reasoningEffort' | 'temperature'
    >
  >,
): AiConfig {
  const { endpoints, activeEndpoint } = getAiEndpointState(aiConfig);
  if (!activeEndpoint) {
    return {
      ...aiConfig,
      ...patch,
    };
  }
  const updated: AiEndpointProfile = {
    ...activeEndpoint,
    ...patch,
  };
  const nextEndpoints = endpoints.map((ep) =>
    ep.id === activeEndpoint.id ? updated : ep,
  );
  return syncAiConfigFromEndpoints(aiConfig, nextEndpoints, activeEndpoint.id);
}

export function toggleFavoriteModel(
  aiConfig: AiConfig,
  modelId: string,
): AiConfig {
  const trimmed = modelId.trim();
  if (!trimmed) return aiConfig;
  const current = aiConfig.favoriteModels ?? [];
  const exists = current.includes(trimmed);
  const nextFavorites = exists
    ? current.filter((m) => m !== trimmed)
    : [trimmed, ...current];
  return patchActiveAiEndpoint(aiConfig, { favoriteModels: nextFavorites });
}
