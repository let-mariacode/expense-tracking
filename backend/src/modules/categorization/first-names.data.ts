// Common Ukrainian and Russian first names, in Cyrillic and in the usual Latin spellings.
// Lowercase, as merchant keys are. Used only to keep people's names away from the LLM.

const UKRAINIAN = `
олександр олексій анатолій андрій антон арсен артем артур богдан борис вадим валентин валерій
василь віктор віталій владислав володимир в'ячеслав геннадій георгій гліб григорій давид данило
денис дмитро евген євген євгеній захар іван ігор ілля кирило костянтин лев леонід максим марко матвій
микита микола мирослав михайло назар назарій олег орест остап павло петро роман руслан святослав
семен сергій станіслав степан тарас тимофій тимур федір філіп юліан юрій ярема ярослав
аліна алла анастасія ангеліна анна антоніна анжела богдана валентина валерія вероніка віка вікторія
віра влада галина ганна дарина дар'я діана євгенія єва єлизавета жанна зінаїда зоряна іванна інна
інга ірина карина катерина кіра крістіна ксенія лариса лідія лілія любов людмила майя маргарита
марина марія марічка мирослава мілана надія наталія наталя неля ніна оксана олександра олена олеся
ольга поліна раїса регіна роксолана руслана світлана сніжана соломія софія таїсія тамара тетяна
уляна христина юлія яна ярина ярослава
саша сергійко оля ліза настя катя маша даша аня таня юля наташа іра люда свєта діма вова петя ваня
`;

const RUSSIAN = `
александр алексей анатолий андрей аркадий артём артемий богдан вениамин виктор виталий владимир
вячеслав геннадий глеб григорий даниил дмитрий евгений егор игорь илья кирилл константин леонид
матвей никита николай олег павел пётр петр роман семён семен сергей станислав степан тимофей фёдор
федор юрий ярослав
алёна алена анастасия ангелина анна валентина валерия вера виктория галина дарья диана евгения
екатерина елена елизавета инна ирина ксения лариса лидия любовь людмила маргарита марина мария
надежда наталия наталья нина оксана олеся ольга полина светлана софия татьяна юлия
`;

const LATIN = `
oleksandr alexander aleksandr oleksii oleksiy alexey aleksey anatolii anatoliy andrii andriy andrey
anton arsen artem artur bohdan bogdan borys boris vadym vadim valentyn valentin valerii valeriy
vasyl vasily viktor victor vitalii vitaliy vladyslav vladislav volodymyr vladimir viacheslav hennadii
heorhii georgiy hlib gleb hryhorii grigory davyd david danylo daniil denys denis dmytro dmitry dmitriy
yevhen evgen yevgeniy evgeny zakhar ivan ihor igor illia ilya kyrylo kirill kostiantyn konstantin
leonid maksym maxim maksim marko matvii mykyta nikita mykola nikolay myroslav mykhailo mikhail nazar
oleh oleg orest ostap pavlo pavel petro petr roman ruslan sviatoslav semen serhii serhiy sergey sergii
stanislav stepan taras tymofii tymur timur fedir yurii yuriy yuri yaroslav
alina alla anastasiia anastasia anhelina angelina anna antonina anzhela bohdana valentyna valentina
valeriia valeria veronika viktoriia viktoria victoria vira vlada halyna galina hanna daryna daria
darya diana yevheniia eva yelyzaveta elizaveta zhanna zoriana ivanna inna iryna irina karyna karina
kateryna katerina ekaterina kira khrystyna kristina kseniia ksenia xenia larysa larisa lidiia liliia
liubov lyubov liudmyla lyudmila maiia marharyta margarita maryna marina mariia maria mariya myroslava
milana nadiia nadiya natalia nataliia nataliya natalya nina oksana oleksandra olena elena olesia olha
olga polina raisa rehina ruslana svitlana svetlana snizhana solomiia sofiia sofia sofiya taisiia
tamara tetiana tetyana tatiana uliana yuliia yuliya julia yana yaryna yaroslava
sasha olya liza nastya katya masha dasha anya tanya yulya natasha ira dima vova petya vanya
`;

export const FIRST_NAMES: ReadonlySet<string> = new Set(
  [UKRAINIAN, RUSSIAN, LATIN].join(" ").split(/\s+/).filter(Boolean),
);
