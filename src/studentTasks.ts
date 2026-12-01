export type StudentTaskLevel =
  | "Podstawowy"
  | "Średni"
  | "Zaawansowany"
  | "Egzaminacyjny";

export type StudentTask = {
  id: string;
  number: number;
  title: string;
  level: StudentTaskLevel;
  category: string;
  stationSetup: string[];
  description: string;
  requirements: string[];
  signalsHint?: string[];
};

export const studentTasks: StudentTask[] = [
  {
    id: "task-1-drawing-wobj1",
    number: 1,
    title: "Rysowanie figury geometrycznej w układzie wobj1",
    level: "Podstawowy",
    category: "Ruch & tPen",
    stationSetup: ["Narzędzie: tPen", "Moduł: Paper (arkusz rysunkowy)", "Układ: wobj1"],
    description:
      "Zaprogramuj robota z pisakiem tPen tak, aby na arkuszu papieru związanym z układem współrzędnych wobj1 narysował kwadrat o boku 80 mm oraz wpisany w niego okrąg lub przekątne. Ruchy dojazdowe i odjazdowe muszą odbywać się nad arkuszem bez pozostawiania śladu tuszu.",
    requirements: [
      "Wykonuj wszystkie ruchy robocze z użyciem układu współrzędnych wobj1 oraz narzędzia tPen.",
      "Dojazd nad punkt startowy i odjazd po zakończeniu rysowania zrealizuj na bezpiecznej wysokości nad kartką (np. z wykorzystaniem Offs).",
      "Kontur prostoliniowy wykonaj ruchem liniowym (MoveL), a łuki lub okrąg ruchem kołowym (MoveC).",
      "Po zakończeniu rysowania wyprowadź robota do pozycji bezpiecznej i wypisz komunikat o zakończeniu na konsoli.",
    ],
  },
  {
    id: "task-2-pers-counter-hmi",
    number: 2,
    title: "Licznik cykli PERS i obsługa dialogu operatora",
    level: "Podstawowy",
    category: "Zmienne PERS & HMI",
    stationSetup: ["Narzędzie: dowolne", "Panel: Console / Variables / Signals"],
    description:
      "Przygotuj program zliczający łączną liczbę wykonanych cykli produkcyjnych w zmiennej trwałej PERS, która zachowuje swoją wartość między kolejnymi uruchomieniami programu oraz po kliknięciu Reset. Przed rozpoczęciem pracy operator ma wybrać tryb działania z okna FlexPendant.",
    requirements: [
      "Zadeklaruj trwałą zmienną PERS przechowującą łączny licznik cykli oraz zmienną VAR dla licznika bieżącej serii.",
      "Wyświetl operatorowi menu wyboru (TPReadFK): uruchomienie cyklu, wyzerowanie licznika PERS lub zakończenie programu.",
      "Przy uruchomieniu cyklu zapytaj operatora o liczbę powtórzeń (TPReadNum), wykonaj zadaną liczbę ruchów pomiędzy dwoma punktami i zwiększaj oba liczniki.",
      "Wypisz na konsoli (TPWrite) wynik bieżącej serii oraz całkowitą wartość licznika PERS i zasygnalizuj zakończenie impulsem wyjścia cyfrowego.",
    ],
    signalsHint: ["doReady", "doCycleComplete"],
  },
  {
    id: "task-3-feeder-palletizing",
    number: 3,
    title: "Paletyzacja 3×2 detali z podajnika grawitacyjnego",
    level: "Średni",
    category: "Paletyzacja & Offs",
    stationSetup: ["Narzędzie: tGripper", "Moduły: Feeder (zapas min. 6 szt.) + Pallet (3×2)"],
    description:
      "Zaprogramuj automatyczne pobieranie sześciu detali z gniazda podajnika grawitacyjnego (Feeder) i układanie ich w regularnej siatce 3×2 na palecie (Pallet). Pozycje odkładcze wyliczaj programowo na podstawie pojedynczego punktu bazowego palety.",
    requirements: [
      "Użyj zagnieżdżonych pętli FOR (wiersze i kolumny) oraz funkcji Offs do wyznaczenia kolejnych gniazd palety zamiast deklarowania 6 oddzielnych punktów.",
      "Każde pobranie i odłożenie realizuj przez punkt podejścia nad detalem, powolny zjazd liniowy (MoveL), sterowanie chwytakiem (doGripper) z krótkim czasem stabilizacji (WaitTime) i pionowy odjazd.",
      "Zapamiętaj numer ostatnio zapełnionego gniazda lub liczbę spaletyzowanych detali w zmiennej PERS.",
      "Po ułożeniu pełnej palety wyświetl podsumowanie na konsoli i wróć do pozycji domowej.",
    ],
    signalsHint: ["doGripper", "doCycleComplete"],
  },
  {
    id: "task-4-conveyor-material-sorting",
    number: 4,
    title: "Sortowanie detali metal / plastik na taśmociągu",
    level: "Średni",
    category: "Sensory & I/O",
    stationSetup: [
      "Narzędzie: tGripper",
      "Moduły: Belt + Pallet + Scrap",
      "Sensory: czujnik obecności + czujnik materiału (Metal)",
    ],
    description:
      "Zbuduj stanowisko z taśmociągiem, który podaje detale pod dwa czujniki (obecności oraz metalu). Robot ma zatrzymywać taśmę po wykryciu detalu, rozpoznawać jego materiał i odkładać detale metalowe na paletę, a plastikowe do pojemnika Scrap.",
    requirements: [
      "Uruchamiaj taśmociąg sygnałem doConveyorRun i zatrzymuj go natychmiast po zadziałaniu czujnika obecności detalu.",
      "Na podstawie sygnału z czujnika materiału podejmij decyzję (IF / ELSE), czy detal trafia na paletę, czy do pojemnika odrzutów Scrap.",
      "Prowadź oddzielne, trwałe liczniki PERS dla detali metalowych i plastikowych.",
      "Po każdym posortowanym detalu wypisz na konsoli jego typ oraz aktualne stany obu liczników.",
    ],
    signalsHint: ["doConveyorRun", "doGripper", "diSensor1 (obecność)", "diSensor2 (metal)"],
  },
  {
    id: "task-5-optical-obstacle-panel",
    number: 5,
    title: "Kontrola optyczna (Jasny / Ciemny) i omijanie przeszkody",
    level: "Zaawansowany",
    category: "Sensory optyczne & Kolizje",
    stationSetup: [
      "Narzędzie: tGripper",
      "Moduły: Panel S1/H1 + Pallet + Scrap",
      "Dodatki: Sensor optyczny (Light/Dark) + Przeszkoda (Wall lub Gate)",
    ],
    description:
      "Ustaw na stole przeszkodę pomiędzy strefą pobrania a strefą odkładczą oraz czujnik optyczny rozróżniający detale jasne i ciemne. Praca robota ma startować po wciśnięciu przycisku S1 na panelu operatorskim, respektować przycisk zatrzymania S2 (NC) i bezpiecznie omijać przeszkodę.",
    requirements: [
      "Przed rozpoczęciem cyklu czekaj na przycisk Start (diS1 = 1) przy spełnionym warunku bezpieczeństwa (diS2 = 1); podczas pracy zapal zieloną lampkę doH1.",
      "Jeżeli podczas cyklu zostanie wciśnięty przycisk Stop (diS2 = 0), zatrzymaj pracę, zgaś doH1, zapal czerwoną lampkę doH2 i wypisz komunikat alarmowy.",
      "Wyznacz trajektorię transferu nad przeszkodą (lub bezpiecznie wokół niej) tak, aby podczas ruchu nie doszło do kolizji z obiektem Obstacle.",
      "Rozdzielaj detale jasne i ciemne na podstawie czujnika optycznego do dwóch różnych miejsc docelowych.",
    ],
    signalsHint: ["diS1", "diS2 (NC)", "doH1", "doH2", "doGripper"],
  },
  {
    id: "task-6-exam-elm08-cycle-time",
    number: 6,
    title: "Stanowisko egzaminacyjne z pomiarem czasu cyklu",
    level: "Egzaminacyjny",
    category: "Kompleksowe",
    stationSetup: [
      "Narzędzie: tGripper",
      "Moduły: Panel S1/H1 + Feeder + Belt + Pallet + Scrap",
      "Sensory: czujnik obecności + czujnik materiału lub optyczny",
    ],
    description:
      "Zaprojektuj kompletny program sterujący zautomatyzowaną celą produkcyjną. Program ma obsługiwać start z panelu operatorskiego, redukcję prędkości roboczej (VelSet), transport detali z podajnika przez taśmociąg do strefy kontroli, sortowanie oraz pomiar czasu pojedynczego cyklu za pomocą zegara clock.",
    requirements: [
      "Zastosuj podział programu na czytelne procedury pomocnicze (PROC) dla pobrania, kontroli/sortowania oraz powrotu do pozycji bazowej.",
      "Zmierz czas trwania każdego pełnego cyklu przy użyciu instrukcji ClkReset, ClkStart, ClkStop i funkcji ClkRead.",
      "Zapisuj całkowitą liczbę dobrych i odrzuconych sztuk w zmiennych PERS, a po zakończeniu cyklu wypisz raport (czas cyklu w sekundach oraz statystyki produkcji).",
      "Zapewnij pełną sygnalizację stanu stanowiska na lampkach panelu operatorskiego (doH1 / doH2) oraz obsługę limitu czasu oczekiwania na detal (\\MaxTime i \\TimeFlag).",
    ],
    signalsHint: ["diS1", "diS2 (NC)", "doH1", "doH2", "doConveyorRun", "doGripper"],
  },
];
