import { BicycleIcon, CarIcon, MotorcycleIcon, PersonSimpleWalkIcon, TruckIcon, type Icon } from '@phosphor-icons/react';
import type { ModeId } from '../domain/modes';

export const MODE_ICON: Record<ModeId, Icon> = {
  car: CarIcon,
  truck: TruckIcon,
  motorcycle: MotorcycleIcon,
  bike: BicycleIcon,
  walk: PersonSimpleWalkIcon,
};
