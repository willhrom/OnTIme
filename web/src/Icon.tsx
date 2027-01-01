const PATHS = {
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M7 10l5 5 5-5', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', tick: 'M5 12.5l4.5 4.5L19 7',
  day: 'M4 5h16v15H4zM4 9h16M8 14h5', week: 'M4 5h16v15H4zM4 9h16M9.3 9v11M14.7 9v11', month: 'M4 5h16v15H4zM4 9h16M4 14.5h16M9.3 9v11M14.7 9v11',
  later: 'M4 13l3-8h10l3 8v7H4zM4 13h5l1 3h4l1-3h5', flag: 'M6 21V4h11l-2 4 2 4H6', bell: 'M6 17V11a6 6 0 0112 0v6l2 1H4zM10 21h4',
  repeat: 'M4 11V9a3 3 0 013-3h12M16 3l3 3-3 3M20 13v2a3 3 0 01-3 3H5M8 21l-3-3 3-3', note: 'M5 7h14M5 12h14M5 17h8', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4.500 4.500', tools: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2', list: 'M4 7l1.500 1.500L8 6M4 15l1.500 1.500L8 14M11 7.500h9M11 15.500h9', pause: 'M9 6v12M15 6v12',
  board: 'M4 5h4.500v14H4zM10 5h4.500v9H10zM16 5h4.500v6H16z', notes: 'M6 3.500h9l4 4V20.500H6zM14.500 3.500V8H19M9 12.500h7M9 16h5', insights: 'M5 20V11M12 20V4M19 20v-6', pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', arrow: 'M5 12h13M13 7l5 5-5 5',
  place: 'M12 21s-6.500-5.600-6.500-11a6.500 6.500 0 0113 0c0 5.400-6.500 11-6.500 11zM12 7.700a2.300 2.300 0 100 4.600 2.300 2.300 0 000-4.600z', people: 'M9 5a3.200 3.200 0 100 6.400A3.200 3.200 0 009 5zM3 19c.400-3 2.700-4.800 6-4.800s5.600 1.800 6 4.800M15.500 5.300a3 3 0 010 5.800M17 14.600c2.200.600 3.600 2.100 4 4.400', link: 'M10 14a4 4 0 005.700 0l3-3A4 4 0 0013 5.300l-1 1M14 10a4 4 0 00-5.700 0l-3 3A4 4 0 0011 18.700l1-1', star: 'M12 4l2.400 5 5.500.700-4 3.800 1 5.500-4.900-2.700L7.100 19l1-5.500-4-3.800 5.500-.700z', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ n }: { n: IconName }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>
);
