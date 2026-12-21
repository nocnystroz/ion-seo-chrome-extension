/*
 * Ion SEO — polskie słowa funkcyjne (stop-words) dla n-gramów (F-CNT-02).
 * Własna lista: spójniki, przyimki, zaimki, partykuły, formy „być/mieć”,
 * liczebniki porządkowe i słowa bez treści merytorycznej. Małe litery.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  IonSEO.Stopwords = IonSEO.Stopwords || {};
  IonSEO.Stopwords.pl = new Set(
    (
      'a aby ach acz aczkolwiek aj albo ale ależ ani aż bardziej bardzo bez bo bowiem by byli bym byś była było były być był będzie będą będę ' +
      'cali cała cały chce ci cię ciebie co cokolwiek coraz coś czasami czasem czemu czy czyli często daleko dla dlaczego dlatego do dobrze dokąd dość ' +
      'dr dużo dwa dwaj dwie dwoje dziś dzisiaj gdy gdyby gdyż gdzie gdziekolwiek gdzieś go i ich ile im inna inne inny innych iż ja ją jak jakaś jakby ' +
      'jaki jakichś jakie jakiś jakiż jakkolwiek jako jakoś je jeden jedna jedno jednak jednakże jego jej jemu jest jestem jesteś jeszcze jeśli jeżeli ' +
      'już ją każdy kiedy kilka kimś kto ktokolwiek ktoś która które którego której który których którym którzy ku lat lecz lub ma mają mam mamy ' +
      'mało mi miał miała miało mimo między mną mnie mogą moi moim moja moje może możliwe można mój mu musi my na nad nam nami nas nasi nasz nasza ' +
      'nasze naszego naszych natomiast natychmiast nawet nic nich nie niech niego niej niemu nigdy nim nimi niż no o obok od około on ona one oni ono ' +
      'oraz oto owszem pan pana pani po pod podczas pomimo ponad ponieważ powinien powinna powinni powinno poza prawie przecież przed przede przedtem ' +
      'przez przy raz razie roku również się skąd sobie sobą sposób swoje są ta tak taka taki takie także tam te tego tej temu ten teraz też to tobą ' +
      'tobie toteż trzeba tu tutaj twoi twoim twoja twoje twym twój ty tych tylko tym tys tzw u w wam wami was wasz wasza wasze we według wiele wielu ' +
      'więc więcej wszyscy wszystkich wszystkie wszystkim wszystko wtedy wy właśnie z za zapewne zawsze ze zł znowu znów żaden żadna żadne żadnych że żeby'
    ).split(/\s+/)
  );
})(typeof window !== 'undefined' ? window : self);
