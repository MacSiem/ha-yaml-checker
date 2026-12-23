# YAML Checker 5.4.4: stan × zdarzenie

„Dziś” to zachowanie commita f956a3f, spisane przed zmianą kodu. „Oczekiwane” to kontrakt 5.4.4.
✔ = już działało, ✘ = brak do usunięcia. Pliki testów: `NR` = `tests_ha/test_notifications_repairs.py`,
`SE` = `tests_ha/test_state_events_544.py`, `SY` = `tests/test_scan_robustness_544.py`,
`ST` = `tests/v544-states.test.cjs`, `NL` = `tests/v544-not-loaded.test.cjs`,
`CO` = `tests/v544-contrast.test.cjs`, `LV` = `tests/card-layout-variants.test.cjs`.

## A. Powiadomienie HA, telefon i wpisy w Problemach

| Zdarzenie | Dziś | Oczekiwane | Test |
|---|---|---|---|
| Pierwsza instalacja, są błędy | ✔ jedno powiadomienie, jedna wiadomość na telefon, wpis w Problemach | bez zmian | NR `new_errors_notify_once` |
| Restart HA, błąd trwa | ✘ powiadomienie znika na zawsze (Problemy wracają po skanie) | wraca po skanie startowym, telefon milczy | SE `restart_brings_the_notification_back_without_phones` |
| Zamknięte przez użytkownika, potem skan, przeładowanie albo restart | ✔ nie wraca, bo nic nie wraca | nie wraca do końca problemu, także gdy błędów ubywa | SE `closed_by_the_user_stays_closed` |
| Zamknięte w trakcie przeładowania | ✘ nierozróżniane | liczy się jako zamknięcie | SE `closed_during_a_reload` |
| HA sprząta powiadomienia przy zatrzymaniu | ✘ nierozróżniane | nie jest zamknięciem | SE `home_assistant_stopping_is_not_the_user` |
| Nowy plik z błędem po zamknięciu | ✔ nowe powiadomienie i telefon | bez zmian; zamknięcie jest kasowane | NR `new_errors_notify_once` |
| Błędów ubyło | ✔ cicha zmiana tekstu | bez zmian | NR `fewer_files_rewrite` |
| Błędy zniknęły | ✔ powiadomienie i wpis znikają | bez zmian, telefon czekający na wiadomość już jej nie dostaje | NR, SE `solved_before_the_phone_is_back` |
| configuration.yaml nieczytelny | ✔ błędy „nieznane”: nic nie znika, osobny wpis w Problemach | bez zmian | NR `unreadable_configuration` |
| Przeładowanie | ✔ tekst zostaje | bez zmian | NR `a_reload_corrects` |
| Przeładowanie lub usunięcie w trakcie wysyłki albo zapisu | ✘ stary raport kończy się po usunięciu i odtwarza powiadomienie lub plik | wysyłka przerwana, stary raport nic nie pokazuje ani nie zapisuje; przerwany telefon dostaje wiadomość po przeładowaniu (możliwy duplikat, nigdy brak) | SE `unload_while_a_phone_hangs`, `a_late_report_after_removal` |
| Wyłączenie integracji | ✘ powiadomienie i wpisy zostają | znikają; ponowne włączenie pokazuje bez telefonu | SE `disabling_takes_everything_down` |
| Wyłączenie wpisu, który się nie załadował | ✘ jw. (HA nie woła unload) | znikają | SE `disabling_an_entry_that_failed_to_load` |
| Integracja wyłączona i restart HA | ✔ nic się nie pokazuje | bez zmian | wynika z HA (wpis nie startuje) |
| Usunięcie | ✔ wszystko znika, oba pliki zapisu też | bez zmian | NR `remove_dismisses` |
| Nieudany start i ponowny start | ✘ błąd rejestracji karty omija sprzątanie | wszystkie kroki sprzątane, nasłuchy zwolnione, ponowny start działa | SE `failed_start_releases_listeners` |
| Kanał wyłączony | ✔ powiadomienie znika, pamięć pusta | bez zmian | NR `option_off` |
| Kanał włączony | ✔ ogłasza to, co jest teraz | bez zmian | NR `option_off` |
| Usługa telefonu jeszcze niezarejestrowana | ✘ pominięta na zawsze | dostaje wiadomość, gdy się zarejestruje; inne telefony od razu | SE `phone_registered_later` |
| Telefon zwraca błąd | ✘ pominięty na zawsze | ponowienia po 5 min, 15 min, potem co godzinę, dopóki trwa problem | SE `failing_phone_is_tried_again` |
| Telefon nie odpowiada | ✘ blokuje kolejne raporty bez limitu | limit 30 s, pozostałe telefony dostają | SE `hanging_phone_has_a_limit` |
| Telefon usunięty z opcji | ✔ | nie jest ponawiany | SE `phone_removed_from_options` |
| Brak miejsca (zapis pamięci się nie udaje) | ✘ wyjątek przed wysyłką: brak powiadomienia, w tej sesji już nigdy | powiadomienie i telefon działają, ostrzeżenie w logu | SE `failed_save_does_not_stop` |
| Uszkodzony plik pamięci | ✔ HA odkłada `.corrupt`, start od pustej pamięci (telefon może dostać wiadomość drugi raz) | bez zmian | SE `damaged_or_newer_memory` |
| Plik pamięci z nowszej wersji | ✔ start od pustej pamięci, plik zostaje nadpisany | bez zmian: bez zapisu każdy restart wysyłałby na telefon | SE `damaged_or_newer_memory` |
| Plik pamięci 5.4.3 | – | czytany; zamknięcia z 5.4.3 nie są znane, więc trwający problem pokaże się raz bez telefonu | SE `memory_of_5_4_3` |
| Zmiana języka HA lub opcji panelu | ✘ tekst zostaje w starym języku | nowy tekst przy najbliższym skanie, telefon milczy | SE `language_change` |

## B. Skan i zapis

| Zdarzenie | Dziś | Oczekiwane | Test |
|---|---|---|---|
| Start, restart | ✔ poprzedni wynik do końca skanu startowego | bez zmian | NR `last_scan_is_kept` |
| Przeładowanie lub usunięcie w trakcie skanu | ✔ wynik odrzucony; ✘ zapis w toku może odtworzyć plik po usunięciu | unload czeka na zapis | SE `a_late_save_after_removal` |
| Brak praw do pliku YAML | ✔ ostrzeżenie przy pliku lub `!include`, reszta sprawdzona | bez zmian | `test_syntax.py`, `test_include_graph.py` |
| `!include` ze ścieżką, której system nie przyjmie (znak NUL, samotny surogat) | ✘ cały skan przerwany wyjątkiem | ostrzeżenie w tym wierszu, reszta sprawdzona | SY `impossible_include_path` |
| Bardzo głęboko zagnieżdżony configuration.yaml | ✘ RecursionError przerywa skan | plik sprawdzony, pulpity YAML pominięte | SY `deep_nesting` |
| Nazwa pliku spoza UTF-8 na dysku | ✘ wyniku nie da się wysłać do karty | nazwa ze znakiem zastępczym | SY `undecodable_name` |
| Duży YAML | ✘ każdy plik parsowany 2 razy, configuration.yaml 3 razy (w wątku, nie na pętli zdarzeń) | jeden przebieg na plik; dodatkowy tylko dla configuration.yaml ze słowem „lovelace” | SY `one_pass_per_file` |
| Brak miejsca przy zapisie ostatniego skanu | ✔ wynik w pamięci, ostrzeżenie w logu | bez zmian | SE `failed_save_does_not_stop` |
| Uszkodzony lub nowszy plik ostatniego skanu | ✔ „jeszcze nie sprawdzono” do końca skanu startowego | bez zmian | SE `damaged_or_newer_memory` |
| Diagnostyka wpisu, który się nie załadował | ✘ AttributeError | diagnostyka z pustym skanem | SE `diagnostics_of_an_entry_that_never_loaded` |

## C. Karta: pełna, button, tile, compact

A = administrator, D = domownik.

| Zdarzenie | Rozmiar | Dziś | Oczekiwane | Test |
|---|---|---|---|---|
| Integracja niezaładowana, nieudany start, wyłączona | button, tile, compact | ✘ „Jeszcze nie sprawdzono” albo „Nieskonfigurowane” z martwym „Sprawdź teraz” (A) | „Niedostępna · YAML Checker nie jest załadowany”, bez przycisków; pełne zdanie w etykiecie, w compact widoczne. A: co zrobić; D: poproś administratora | NL |
| jw. | pełna | ✘ nic, dopóki ktoś nie uruchomi skanu; D dostaje zdanie o administratorze w Ustawieniach | to samo zdanie nad zakładkami; pozostałe zakładki działają | NL |
| Załadowana ponownie | wszystkie | ✘ stary komunikat zostaje w Plikach i Wklej | wszystko wraca samo | NL |
| Brak integracji | małe | ✔ „Nieskonfigurowane”, bez przycisków | bez zmian | LV |
| Pierwszy skan jeszcze trwa | małe | ✔ „Jeszcze nie sprawdzono” | bez zmian | LV |
| Encja z YAML karty nie istnieje | button, tile | ✘ cisza | „Brak encji” w drugiej linii, stan co najmniej ostrzeżenie, całość w etykiecie i podpowiedzi | ST |
| jw. | compact, pełna | ✘ cisza | pełne zdanie na karcie; znika po powrocie encji | ST |
| Zerwane połączenie, zmiana konta lub roli | pełna | ✔ wyniki i zapytania unieważnione | bez zmian | `runtime-contract.test.cjs` |
| Zmiana konta, roli lub połączenia w trakcie „Sprawdź teraz” | małe | ✘ komunikat dla poprzedniego konta | bez komunikatu, przycisk wolny | ST |
| Zmiana języka | wszystkie | ✔ przerysowanie; ✘ komunikat „Sprawdź teraz” w starym języku | w bieżącym języku | ST |
| Błąd HA (skan, encje, szablon) | pełna | ✘ surowy tekst, zwykle po angielsku; błąd skanu plików przemilczany | zdanie PL/EN; szczegół Jinja tylko jako podpisany „Szczegóły z Home Assistant” | ST |
| Tysiące znalezisk | pełna | ✘ każdy wiersz w DOM; heurystyka kwadratowa | najwyżej 500 wierszy na listę i „…i jeszcze N”; liczba odczytów linii rośnie liniowo | ST |
| Jasny i ciemny motyw, wskaźnik, aktywna zakładka | wszystkie | ✘ aktywna zakładka 3,7:1, krótka wartość kafelka poniżej 3:1 | min. 4,5:1 | CO |
| Wąska kolumna | pełna | ✔ brak `flex-basis` w px w układach kolumnowych; ✘ rząd przycisków szablonu się nie zawija, długa nazwa encji wychodzi 30 px poza kartę przy 300 px | zawijają się | CO |
