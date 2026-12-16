import avatar from '../assets/avatar.png'

// Símbolo do colégio em formato de foto de perfil.
export default function Avatar({ className = 'size-12' }: { className?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full bg-white ring-2 ring-sun ${className}`}>
      <img src={avatar} alt="" className="size-[84%]" />
    </span>
  )
}
