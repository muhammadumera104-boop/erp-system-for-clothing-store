import { doc, onSnapshot } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { templateOf } from '../../shared/templates';
import { db } from './firebase';
import { site } from './tenant';

export interface SiteInfo { shopName: string; template: string; tagline: string; phone: string; address: string; active: boolean }

/** This website's public card and its template. The original shop is the clothing template. */
export function useSite() {
  const [info, setInfo] = useState<SiteInfo | null | undefined>(site ? undefined : null);
  useEffect(() => {
    if (!site) return;
    return onSnapshot(doc(db, 'sites', site), (s) => setInfo(s.exists() ? (s.data() as SiteInfo) : null), () => setInfo(null));
  }, []);
  return { info, template: templateOf(info?.template), loading: info === undefined, missing: !!site && (info === null || info?.active === false) };
}
