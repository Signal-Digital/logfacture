/** Modèles de réponse fournis par défaut (Messagerie V2). Variables : {prenom}, {contact}, {entreprise}, {signature}. */
export interface MessageTemplateData { id: string; name: string; subject: string; body: string; builtin?: boolean }

export const DEFAULT_MESSAGE_TEMPLATES: MessageTemplateData[] = [
  { id: 'remerciement-rdv', builtin: true, name: 'Proposer un rendez-vous', subject: 'Re : {sujet}',
    body: 'Bonjour {prenom},\n\nMerci pour votre réponse. Je vous propose un court échange de 30 minutes pour mieux comprendre vos besoins pour {entreprise}. Quel créneau vous conviendrait cette semaine ou la suivante ?\n\n{signature}' },
  { id: 'envoi-infos', builtin: true, name: 'Envoyer des informations', subject: 'Re : {sujet}',
    body: 'Bonjour {prenom},\n\nComme convenu, voici quelques informations sur ma façon de travailler : un premier échange gratuit, une proposition écrite et chiffrée, puis un calendrier clair. Je reste disponible pour en parler de vive voix.\n\n{signature}' },
  { id: 'confirmation-rdv', builtin: true, name: 'Confirmer un rendez-vous', subject: 'Confirmation de notre rendez-vous',
    body: 'Bonjour {prenom},\n\nJe vous confirme notre rendez-vous. N’hésitez pas à me prévenir si l’horaire ne vous convient plus.\n\n{signature}' },
  { id: 'pas-maintenant', builtin: true, name: 'Pas le bon moment', subject: 'Re : {sujet}',
    body: 'Bonjour {prenom},\n\nMerci pour votre retour, je comprends tout à fait. Je ne vous relancerai pas d’ici là ; vous pouvez me recontacter à tout moment si le sujet revient d’actualité pour {entreprise}.\n\n{signature}' },
  { id: 'opposition', builtin: true, name: 'Accuser réception d’une opposition', subject: 'Re : {sujet}',
    body: 'Bonjour,\n\nC’est bien noté : vous ne recevrez plus de message de ma part. Vos coordonnées sont inscrites sur ma liste d’opposition.\n\n{signature}' },
];
