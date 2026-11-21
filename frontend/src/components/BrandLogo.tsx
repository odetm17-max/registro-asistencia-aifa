interface BrandLogoProps {
  className?: string;
  wrapperClassName?: string;
  /** Para superficies oscuras (navy): añade chip blanco para visibilidad. */
  inverse?: boolean;
}

export function BrandLogo({
  className = 'h-10 md:h-12',
  wrapperClassName = '',
  inverse = false,
}: BrandLogoProps) {
  return (
    <div
      className={`logo-wrap ${inverse ? 'inverse' : ''} ${wrapperClassName}`}
    >
      <img
        src="/logo_carga_aerea.png"
        alt="Logo Carga Aérea"
        className={`w-auto max-w-full object-contain [image-rendering:crisp-edges] print:hidden ${className}`}
      />
    </div>
  );
}
