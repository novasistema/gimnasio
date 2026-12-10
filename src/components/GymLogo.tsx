import { useEffect, useState } from 'react';
import { Dumbbell } from 'lucide-react';
import { sanitizeLogoUrl } from '../lib/formatters';

interface GymLogoProps {
  logoUrl?: string | null;
  gymName?: string | null;
  sizeClass?: string;
  iconClass?: string;
}

export function GymLogo({
  logoUrl,
  gymName,
  sizeClass = 'w-8 h-8 rounded-lg',
  iconClass = 'w-4 h-4',
}: GymLogoProps) {
  const safeLogo = sanitizeLogoUrl(logoUrl);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [safeLogo]);

  if (safeLogo && !imgError) {
    return (
      <div
        className={`${sizeClass} bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0`}
      >
        <img
          src={safeLogo}
          alt={gymName ? `Logo de ${gymName}` : 'Logo del gimnasio'}
          onError={() => setImgError(true)}
          className="w-full h-full object-contain p-0.5"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} bg-slate-900 text-white flex items-center justify-center shrink-0`}
    >
      <Dumbbell className={iconClass} />
    </div>
  );
}
