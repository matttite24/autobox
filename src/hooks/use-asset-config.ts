import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { Bicycle01Icon, Bus01Icon, Car01Icon, ComputerIcon, Motorbike01Icon, PackageIcon, TruckIcon } from "hugeicons-react";

export type AssetConfig = {
  assetLabel: string;
  assetLabelPlural: string;
  assetIcon?: string;
  identifierLabel: string;
  useIdentifier: boolean;
  useYear: boolean;
  useColor: boolean;
  useVIN: boolean;
  useSerial: boolean;
  useMileage: boolean;
  useEngineSize: boolean;
  useTireSize: boolean;
  
  AssetIcon: React.ElementType;
};

export const DEFAULT_ASSET_CONFIG: AssetConfig = {
  assetLabel: "Vehículo",
  assetLabelPlural: "Vehículos",
  assetIcon: "car",
  identifierLabel: "Placa",
  useIdentifier: true,
  useYear: true,
  useColor: true,
  useVIN: true,
  useSerial: false,
  useMileage: true,
  useEngineSize: false,
  useTireSize: false,
  AssetIcon: Car01Icon,
};

const ICON_MAP: Record<string, React.ElementType> = {
  "car": Car01Icon,
  "motorbike": Motorbike01Icon,
  "truck": TruckIcon,
  "bus": Bus01Icon,
  "bicycle": Bicycle01Icon,
  "computer": ComputerIcon,
  "package": PackageIcon,
};

export function useAssetConfig(): AssetConfig {
  const { orgId } = useOrg();
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");

  if (settings === undefined) {
    // Loading state, return default to avoid flashes
    return DEFAULT_ASSET_CONFIG;
  }

  const baseConfig = settings?.assetConfig ?? DEFAULT_ASSET_CONFIG;
  const savedIcon = baseConfig.assetIcon || "car";

  return {
    ...DEFAULT_ASSET_CONFIG,
    ...baseConfig,
    AssetIcon: ICON_MAP[savedIcon] || Car01Icon,
  };
}
