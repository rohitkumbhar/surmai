#!/bin/sh
# Reads the places, the hotels and the borders for pick_places from a file of
# OpenStreetMap. Gazetteer keeps the one of the world, and its image has osmium:
#
#   docker run --rm --network none --user "$(id -u):$(id -g)" \
#       -v surmai_gazetteer_data:/data:ro -v "$PWD/scripts/pick_places/read.sh:/read.sh:ro" -v /some/folder:/out \
#       --entrypoint sh ghcr.io/rohitkumbhar/surmai-gazetteer:main /read.sh /data/source/planet.osm.pbf /out
#
# That takes about ten minutes and 10 GB in the folder.
set -e
cd "$2"
places="nwr/place=city,town,village,hamlet,island n/place=suburb,neighbourhood"
stays="nwr/tourism=hotel,hostel,guest_house,motel,apartment,chalet nwr/leisure=resort"
borders="r/ISO3166-1 r/ISO3166-2"
osmium tags-filter --no-progress --overwrite "$1" $places $stays $borders -o picked.osm.pbf

echo '{"area_tags": true, "linear_tags": false}' > export.json
part() {
    name=$1; shapes=$2; shift 2
    osmium tags-filter --no-progress --overwrite picked.osm.pbf "$@" -o "$name.osm.pbf"
    # Some borders are broken, which osmium says at the end; the rest is there
    osmium export --no-progress --overwrite --config export.json --geometry-types "$shapes" \
        -f geojsonseq -x print_record_separator=false "$name.osm.pbf" -o "$name.json" || echo "some $name are left out"
    rm "$name.osm.pbf"
}
part places point,polygon $places &
part stays point,polygon $stays &
part borders polygon $borders &
wait
rm picked.osm.pbf export.json
