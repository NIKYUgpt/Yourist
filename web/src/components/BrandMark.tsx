import { Scale } from 'lucide-react';

interface BrandMarkProps {
  size?: 'sm' | 'lg';
  subtitle?: string;
}

export function BrandMark({ size = 'sm', subtitle }: BrandMarkProps) {
  return (
    <div className={`brand ${size === 'lg' ? 'brand-lg' : ''}`}>
      <div className="brand-badge">
        <Scale size={size === 'lg' ? 28 : 19} strokeWidth={2.2} />
      </div>
      <div>
        <div className="brand-name">Yourist</div>
        {subtitle ? <div className="brand-subtitle">{subtitle}</div> : null}
      </div>
    </div>
  );
}
