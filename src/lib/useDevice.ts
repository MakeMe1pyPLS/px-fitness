import { useEffect, useState } from 'react';
import { deviceKind, type Device } from './device';

/** Current device; also mirrored on <html data-device="…"> for CSS and tests. */
export function useDevice(): Device {
  const [d, setD] = useState<Device>(() => deviceKind());
  useEffect(() => {
    const on = () => setD(deviceKind());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  useEffect(() => { document.documentElement.dataset.device = d; }, [d]);
  return d;
}
