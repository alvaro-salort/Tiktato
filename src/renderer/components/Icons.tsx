export type IconName =
  | 'music'
  | 'monitor'
  | 'coins'
  | 'volume'
  | 'moon'
  | 'sun'
  | 'settings'
  | 'help'
  | 'eye'
  | 'gift'
  | 'follow'
  | 'share'
  | 'like'
  | 'chat'
  | 'bolt'
  | 'play'
  | 'stop'
  | 'edit'
  | 'trash'
  | 'close'
  | 'star'
  | 'starFilled'
  | 'refresh'
  | 'copy'
  | 'external'
  | 'window'
  | 'check'
  | 'update'
  | 'upload'
  | 'shield';

interface IconProps {
  name: IconName;
  className?: string;
}

export function Icon({ name, className = '' }: IconProps) {
  const cls = className ? `icon ${className}` : 'icon';
  switch (name) {
    case 'music':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <path
            d="M128,168a32,32,0,1,1-32-32h32V40l88,24V144a32,32,0,1,1-32-32h32V79.27L128,55.27Z"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'monitor':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <rect
            x="32"
            y="48"
            width="192"
            height="144"
            rx="16"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
          <line
            x1="160"
            y1="224"
            x2="96"
            y2="224"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
          <line
            x1="128"
            y1="192"
            x2="128"
            y2="224"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'coins':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <circle
            cx="96"
            cy="128"
            r="56"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
          <path
            d="M128,88.42A56,56,0,1,1,128,167.58"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
          <path
            d="M160,88.42A56,56,0,1,1,160,167.58"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'volume':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <path
            d="M152,40V216L80,160H32a8,8,0,0,1-8-8V104a8,8,0,0,1,8-8H80L152,40Z"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
          <path
            d="M192,104a40,40,0,0,1,0,48M216,80a80,80,0,0,1,0,96"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'moon':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <path
            d="M216,112.11a96,96,0,1,1-104-96,96.16,96.16,0,0,0,104,96Z"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'sun':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <circle
            cx="128"
            cy="128"
            r="56"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
          <line x1="128" y1="32" x2="128" y2="16" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="128" y1="240" x2="128" y2="224" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="32" y1="128" x2="16" y2="128" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="240" y1="128" x2="224" y2="128" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="60" y1="60" x2="48" y2="48" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="196" y1="60" x2="208" y2="48" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="60" y1="196" x2="48" y2="208" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="196" y1="196" x2="208" y2="208" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
        </svg>
      );
    case 'settings':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <circle cx="128" cy="128" r="40" fill="none" stroke="currentColor" stroke-width="16" />
          <path
            d="M232,120H214.28a86.69,86.69,0,0,0-8.31-20l12.56-12.56a8,8,0,0,0,0-11.31l-17-17a8,8,0,0,0-11.31,0L177.66,71.69a86.69,86.69,0,0,0-20-8.31V45.65A8,8,0,0,0,150,37.66H126a8,8,0,0,0-7.66,8v17.73a86.69,86.69,0,0,0-20,8.31L85.78,59.14a8,8,0,0,0-11.31,0l-17,17a8,8,0,0,0,0,11.31L70,99.98a86.69,86.69,0,0,0-8.31,20H44a8,8,0,0,0-8,8v24a8,8,0,0,0,8,8H61.69a86.69,86.69,0,0,0,8.31,20L57.44,192.54a8,8,0,0,0,0,11.31l17,17a8,8,0,0,0,11.31,0L98.31,208.29a86.69,86.69,0,0,0,20,8.31v17.75a8,8,0,0,0,7.66,8h24a8,8,0,0,0,8-7.66V216.6a86.69,86.69,0,0,0,20-8.31l12.56,12.56a8,8,0,0,0,11.31,0l17-17a8,8,0,0,0,0-11.31l-12.56-12.56a86.69,86.69,0,0,0,8.31-20H232a8,8,0,0,0,8-8V128A8,8,0,0,0,232,120Z"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'help':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <circle cx="128" cy="128" r="96" fill="none" stroke="currentColor" stroke-width="16" />
          <circle cx="128" cy="180" r="12" fill="currentColor" />
          <path
            d="M128,144v-8a28,28,0,1,0-28-28"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'eye':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <path
            d="M128,56C48,56,16,128,16,128s32,72,112,72,112-72,112-72S208,56,128,56Z"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
          <circle cx="128" cy="128" r="36" fill="none" stroke="currentColor" stroke-width="16" />
        </svg>
      );
    case 'gift':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <rect x="40" y="80" width="176" height="48" rx="8" fill="none" stroke="currentColor" stroke-width="16" />
          <path d="M128,80V208M192,128v80H64V128" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M128,80H92a28,28,0,1,1,28-28V80Zm0,0h36a28,28,0,1,0-28-28V80Z" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
    case 'follow':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <path
            d="M104,136A56,56,0,1,0,48,80,56.06,56.06,0,0,0,104,136Zm0,32c-39.76,0-72,21.49-72,48a8,8,0,0,0,8,8H168a8,8,0,0,0,8-8C176,189.49,143.76,168,104,168Zm96-56v32m16-16H184"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'share':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <circle cx="64" cy="128" r="32" fill="none" stroke="currentColor" stroke-width="16" />
          <circle cx="176" cy="64" r="32" fill="none" stroke="currentColor" stroke-width="16" />
          <circle cx="176" cy="192" r="32" fill="none" stroke="currentColor" stroke-width="16" />
          <line x1="91.68" y1="114.16" x2="148.32" y2="77.84" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="91.68" y1="141.84" x2="148.32" y2="178.16" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
        </svg>
      );
    case 'like':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <path
            d="M178,32c-20.65,0-38.73,8.88-50,23.89C116.73,40.88,98.65,32,78,32A62.07,62.07,0,0,0,16,94c0,70,104,130,112,130s112-60,112-130A62.07,62.07,0,0,0,178,32Z"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'chat':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <path
            d="M45.42,176.64A95.88,95.88,0,0,1,32,128C32,74.98,74.98,32,128,32s96,42.98,96,96-42.98,96-96,96a95.88,95.88,0,0,1-48.64-13.42L32,224Z"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
          <circle cx="88" cy="128" r="12" fill="currentColor" />
          <circle cx="128" cy="128" r="12" fill="currentColor" />
          <circle cx="168" cy="128" r="12" fill="currentColor" />
        </svg>
      );
    case 'bolt':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <polygon
            points="160 16 48 144 120 144 96 240 208 112 136 112 160 16"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
    case 'play':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <polygon points="80 40 200 128 80 216 80 40" fill="currentColor" />
        </svg>
      );
    case 'stop':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <rect x="64" y="64" width="128" height="128" rx="16" fill="currentColor" />
        </svg>
      );
    case 'edit':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <path
            d="M96,216H48a8,8,0,0,1-8-8V160L168,32a24,24,0,0,1,34,0l22,22a24,24,0,0,1,0,34Z"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
          <line x1="144" y1="56" x2="200" y2="112" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
        </svg>
      );
    case 'trash':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <line x1="216" y1="56" x2="40" y2="56" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="104" y1="104" x2="104" y2="168" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <line x1="152" y1="104" x2="152" y2="168" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <path d="M200,56V208a8,8,0,0,1-8,8H64a8,8,0,0,1-8-8V56" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M168,56V40a16,16,0,0,0-16-16H104A16,16,0,0,0,88,40V56" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
    case 'close':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <line x1="200" y1="56" x2="56" y2="200" stroke="currentColor" stroke-width="18" stroke-linecap="round" />
          <line x1="200" y1="200" x2="56" y2="56" stroke="currentColor" stroke-width="18" stroke-linecap="round" />
        </svg>
      );
    case 'star':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <polygon
            points="128 24 159.4 89.2 232 99.6 179.5 150.4 192 222.4 128 188.2 64 222.4 76.5 150.4 24 99.6 96.6 89.2 128 24"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="18"
          />
        </svg>
      );
    case 'starFilled':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <polygon
            points="128 24 159.4 89.2 232 99.6 179.5 150.4 192 222.4 128 188.2 64 222.4 76.5 150.4 24 99.6 96.6 89.2 128 24"
            fill="currentColor"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="14"
          />
        </svg>
      );
    case 'refresh':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <polyline points="176 48 216 48 216 88" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M216,128a88,88,0,1,1-25.77-62.23L216,88" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
    case 'copy':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <rect x="88" y="88" width="128" height="128" rx="12" fill="none" stroke="currentColor" stroke-width="16" />
          <path d="M168,88V52a12,12,0,0,0-12-12H52A12,12,0,0,0,40,52V156a12,12,0,0,0,12,12H88" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
        </svg>
      );
    case 'external':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <polyline points="152 40 216 40 216 104" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
          <line x1="112" y1="144" x2="216" y2="40" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <path d="M184,144v64a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V80a8,8,0,0,1,8-8h64" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
    case 'window':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <rect x="32" y="48" width="192" height="160" rx="16" fill="none" stroke="currentColor" stroke-width="16" />
          <line x1="32" y1="96" x2="224" y2="96" stroke="currentColor" stroke-width="16" />
          <circle cx="68" cy="72" r="8" fill="currentColor" />
          <circle cx="96" cy="72" r="8" fill="currentColor" />
        </svg>
      );
    case 'check':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <polyline points="48 136 104 192 216 72" fill="none" stroke="currentColor" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
    case 'update':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <circle cx="128" cy="128" r="96" fill="none" stroke="currentColor" stroke-width="16" />
          <polyline points="92 128 128 164 164 128" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
          <line x1="128" y1="88" x2="128" y2="164" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
        </svg>
      );
    case 'upload':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <polyline points="88 88 128 48 168 88" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
          <line x1="128" y1="48" x2="128" y2="160" stroke="currentColor" stroke-width="16" stroke-linecap="round" />
          <path d="M216,152v56a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V152" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
    case 'shield':
      return (
        <svg class={cls} viewBox="0 0 256 256" aria-hidden="true">
          <path
            d="M40,114.79V56a8,8,0,0,1,8-8H208a8,8,0,0,1,8,8v58.79c0,84.15-71.43,111.83-85.54,116.51a7.54,7.54,0,0,1-4.92,0C111.43,226.62,40,198.94,40,114.79Z"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="16"
          />
        </svg>
      );
  }
}
