function BrandLogo({ className = '', size = 'md', subtitle }) {
  const imageSize = size === 'sm' ? 'h-12 w-[55px]' : 'h-16 w-[73px]'
  const nameSize = size === 'sm' ? 'text-sm' : 'text-base'

  return (
    <span className={`inline-flex min-w-0 items-center gap-3 ${className}`}>
      <img
        alt=""
        className={`${imageSize} brand-logo-image shrink-0 object-contain`}
        height="768"
        src="/radhames-car-services-logo.png"
        width="880"
      />
      <span className="min-w-0 leading-tight">
        <span
          className={`brand-logo-name block truncate font-bold tracking-tight text-slate-950 ${nameSize}`}
        >
          <span className="brand-logo-name-accent">Radhames</span> Car Services
        </span>
        {subtitle && (
          <span className="mt-1 block truncate text-xs text-slate-500">
            {subtitle}
          </span>
        )}
      </span>
    </span>
  )
}

export default BrandLogo
