import Icon from '../ui/Icon.jsx'

function ServiceCard({ description, icon, title }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-6 transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-[0_16px_40px_-28px_rgba(15,35,70,0.35)]">
      <span className="grid size-11 place-items-center rounded-xl bg-blue-50 text-blue-800">
        <Icon name={icon} />
      </span>
      <h3 className="mt-5 text-base font-semibold text-slate-950">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
    </article>
  )
}

export default ServiceCard
