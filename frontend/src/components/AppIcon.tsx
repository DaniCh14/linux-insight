import { AppWindow, AudioLines, CodeXml, Cog, Folder, Globe, Network, Terminal } from 'lucide-react'
import {
  siBlender,
  siBrave,
  siDiscord,
  siDocker,
  siFirefoxbrowser,
  siGimp,
  siGit,
  siGnome,
  siGooglechrome,
  siKdeplasma,
  siLibreoffice,
  siNodedotjs,
  siNpm,
  siObsstudio,
  siOpera,
  siPython,
  siSignal,
  siSpotify,
  siSteam,
  siTelegram,
  siThunderbird,
  siVivaldi,
  siVlcmediaplayer,
  siVscodium,
  type SimpleIcon,
} from 'simple-icons'

const brands = new Map<string, SimpleIcon>([
  ['firefox', siFirefoxbrowser],
  ['firefox-esr', siFirefoxbrowser],
  ['firefox web browser', siFirefoxbrowser],
  ['chrome', siGooglechrome],
  ['google chrome', siGooglechrome],
  ['google-chrome', siGooglechrome],
  ['chromium', siGooglechrome],
  ['brave', siBrave],
  ['brave-browser', siBrave],
  ['opera', siOpera],
  ['vivaldi', siVivaldi],
  ['thunderbird', siThunderbird],
  ['discord', siDiscord],
  ['telegram', siTelegram],
  ['telegram-desktop', siTelegram],
  ['signal', siSignal],
  ['spotify', siSpotify],
  ['steam', siSteam],
  ['vlc', siVlcmediaplayer],
  ['blender', siBlender],
  ['gimp', siGimp],
  ['obs', siObsstudio],
  ['soffice.bin', siLibreoffice],
  ['git', siGit],
  ['codium', siVscodium],
  ['node', siNodedotjs],
  ['npm', siNpm],
  ['docker', siDocker],
  ['dockerd', siDocker],
  ['plasmashell', siKdeplasma],
])

function brandFor(name: string) {
  if (/^python(\d+(\.\d+)?)?$/.test(name)) return siPython
  if (name.startsWith('gnome-')) return siGnome
  return brands.get(name.replace(/-bin$/, ''))
}

function category(name: string) {
  if (/^(bash|zsh|fish|sh|konsole|kitty|.*terminal)$/.test(name)) return <Terminal />
  if (/^(code|visual studio code|codex|vim|nvim)$/.test(name)) return <CodeXml />
  if (/^(pipewire|pulseaudio|wireplumber)/.test(name)) return <AudioLines />
  if (/^(nautilus|dolphin|thunar)$/.test(name)) return <Folder />
  if (/^(networkmanager|wpa_supplicant|sshd)/.test(name)) return <Network />
  if (/^(systemd|dbus|kworker|xorg|.*-daemon)/.test(name)) return <Cog />
  if (/^(web content|isolated web|webisolated)/.test(name)) return <Globe />
  return <AppWindow />
}

export function AppIcon({ name, executable }: { name: string; executable?: string | null }) {
  const key = (executable || name).toLowerCase()
  const brand = brandFor(key) ?? brandFor(name.toLowerCase())
  return (
    <span className="app-icon" aria-hidden="true">
      {brand ? (
        <svg viewBox="0 0 24 24" data-brand={brand.slug} fill={'#' + brand.hex}>
          <path d={brand.path} />
        </svg>
      ) : (
        category(key)
      )}
    </span>
  )
}
