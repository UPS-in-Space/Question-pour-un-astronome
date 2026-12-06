# Site + banque de quiz : Apache et PHP avec l'extension zip
FROM php:8.3-apache
RUN apt-get update && apt-get install -y --no-install-recommends libzip-dev \
    && docker-php-ext-install zip \
    && a2enmod headers rewrite expires \
    && rm -rf /var/lib/apt/lists/*
# Envoi de quiz jusqu'à 30 Mo
RUN printf "upload_max_filesize=32M\npost_max_size=34M\nsession.cookie_secure=1\nexpose_php=Off\n" > /usr/local/etc/php/conf.d/qpa.ini
# Dossier des données de la banque (volume), hors du site
RUN mkdir -p /var/www/qpa-banque-donnees && chown www-data:www-data /var/www/qpa-banque-donnees
# Apache est derrière Caddy (HTTPS) : on fait confiance à l'en-tête X-Forwarded-Proto
RUN printf "SetEnvIf X-Forwarded-Proto https HTTPS=on\n" > /etc/apache2/conf-enabled/qpa-proxy.conf
# Mêmes règles que serveur/htaccess-exemple (en-têtes de sécurité, types, dossiers internes bloqués)
COPY htaccess-exemple /tmp/qpa-htaccess
RUN { echo '<Directory /var/www/html>'; cat /tmp/qpa-htaccess; echo '</Directory>'; } > /etc/apache2/conf-available/qpa.conf     && a2enconf qpa && rm /tmp/qpa-htaccess
