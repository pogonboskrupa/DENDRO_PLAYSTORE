export const bs = {
  'app.loading': 'Učitavanje…',
  'app.storageError': 'Lokalna pohrana nije dostupna. Podaci se neće sačuvati.',
  'map.attribution.none': 'Nema podloge karte — uvezite offline kartu.',
  'map.locate': 'Moja lokacija',
  'map.locating': 'Tražim lokaciju…',
  'map.locationError': 'Lokacija nije dostupna: {reason}',
  'menu.language': 'Jezik',
  'menu.about': 'O aplikaciji',
  'disclosure.location.title': 'Pristup lokaciji',
  'disclosure.location.body':
    '{app} koristi lokaciju uređaja da prikaže vaš položaj na karti i da snima trag dok je snimanje uključeno, i kada je ekran ugašen. Lokacija se čuva samo na ovom uređaju i nikada se ne šalje.',
  'disclosure.continue': 'Nastavi',
  'disclosure.cancel': 'Ne sada',
  'about.offline': 'Radi bez interneta. Nema naloga, nema servera, nema analitike.',
  'about.disclaimer':
    'Pomoćni alat. Tačnost GPS-a varira; aplikacija ne zamjenjuje službenu navigaciju ni planinarsku opremu.',
  'rec.start': 'Snimaj trag',
  'rec.stop': 'Zaustavi snimanje',
  'rec.trackName': 'Trag {date}',
  'rec.notificationTitle': 'Snimanje traga',
  'rec.notificationText': 'Lokacija se snima na uređaju.',
  'rec.permissionDenied': 'Bez dozvole za lokaciju snimanje nije moguće.',
  'rec.saveError': 'Tačka nije sačuvana: {reason}',
  'rec.resumed': 'Snimanje se nastavlja ({count} tačaka nadoknađeno).',
  'rec.recovered': 'Snimanje je bilo prekinuto. Trag je sačuvan ({count} tačaka nadoknađeno).',
  'rec.paused': 'Pauza — nema kretanja',
  'rec.resumeError': 'Oporavak traga nije uspio: {reason}',
  'common.close': 'Zatvori',
} as const;

export type MessageKey = keyof typeof bs;
